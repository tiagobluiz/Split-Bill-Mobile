import "react-native-gesture-handler";
import { useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from "@expo-google-fonts/inter";
import { PublicSans_700Bold, PublicSans_900Black } from "@expo-google-fonts/public-sans";

import { AppThemeProvider } from "../src/theme/provider";
import { getBackupRevision, useSplitStore } from "../src/features/split/store";
import { readReminderGeneration } from "../src/storage/reminderGeneration";
import { PALETTE } from "../src/theme/palette";
import { getDefaultTranslationSettings, t, translateWithSettings } from "../src/i18n";
import { LocalizationProvider } from "../src/i18n/provider";
import { getDeviceLocale } from "../src/lib/device";
import { normalizeInternalRoute } from "../src/lib/internalRoute";
import { initializeTelemetry, recordError } from "../src/lib/telemetry";
import { ProfileSetupGate } from "../src/features/split/screens/home/ProfileSetupGate";
import { WhatsNewProvider } from "../src/features/split/screens/home/WhatsNewGate";

export const unstable_settings = { initialRouteName: "index" };

void SplashScreen.preventAutoHideAsync();
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  if (typeof error === "string" && error.trim()) {
    return error;
  }
  return "Unknown bootstrap error";
}

function reportBootstrapFailure(error: unknown, attempt: "initial" | "retry") {
  const message = getErrorMessage(error);
  console.error(`Split Bill bootstrap ${attempt} failed: ${message}`, error);
  recordError(error, {
    area: "bootstrap",
    attempt,
    message,
  });
  return message;
}

function useNotificationObserver(restoringBackup: boolean, onReminderSignal?: () => Promise<void> | void) {
  const restoreInProgress = useRef(restoringBackup);
  const restoreStartRevision = useRef(getBackupRevision());
  const pendingReminder = useRef<{ route: string; revision: number; generation: unknown } | null>(null);
  if (restoringBackup && !restoreInProgress.current) restoreStartRevision.current = getBackupRevision();
  restoreInProgress.current = restoringBackup;
  useEffect(() => {
    if (restoringBackup || !pendingReminder.current) return;
    const pending = pendingReminder.current;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryOnActive: ReturnType<typeof AppState.addEventListener> | undefined;
    const isCurrent = () => active && !restoreInProgress.current && pendingReminder.current === pending;
    const validate = async (retry = true) => {
      let generation: string | null;
      try {
        generation = await readReminderGeneration();
      } catch {
        if (!isCurrent()) return;
        if (retry) {
          retryTimer = setTimeout(() => void validate(false), 500);
        } else {
          retryOnActive = AppState.addEventListener("change", (state) => {
            if (state !== "active") return;
            retryOnActive?.remove();
            if (isCurrent()) void validate();
          });
        }
        return;
      }
      // Another restore can interrupt this read. Its completion will retry the same tap.
      if (!isCurrent()) return;
      pendingReminder.current = null;
      if (pending.revision === getBackupRevision() && pending.generation === generation) {
        router.push(pending.route);
      }
    };
    void validate();
    void onReminderSignal?.();
    return () => {
      active = false;
      clearTimeout(retryTimer);
      retryOnActive?.remove();
    };
  }, [restoringBackup, onReminderSignal]);
  useEffect(() => {
    const reconcileReminders = () => {
      void onReminderSignal?.();
    };
    const redirectToReminder = async (data?: Record<string, unknown>) => {
      const targetRoute = normalizeInternalRoute(data?.url);
      if (restoreInProgress.current) {
        if (targetRoute) pendingReminder.current = { route: targetRoute, revision: restoreStartRevision.current, generation: data?.reminderGeneration ?? null };
        return;
      }
      if (targetRoute) {
        pendingReminder.current = null;
        const revision = getBackupRevision();
        const generation = await readReminderGeneration().catch(() => undefined);
        if (generation === undefined || generation !== (data?.reminderGeneration ?? null) ||
            revision !== getBackupRevision()) return;
        if (restoreInProgress.current) {
          pendingReminder.current = { route: targetRoute, revision, generation };
          return;
        }
        router.push(targetRoute);
      }
      reconcileReminders();
    };

    void Notifications.getLastNotificationResponseAsync().then((response) => {
      void redirectToReminder(response?.notification.request.content.data);
      if (
        response &&
        typeof Notifications.clearLastNotificationResponseAsync === "function"
      ) {
        void Notifications.clearLastNotificationResponseAsync();
      }
    });

    const responseSubscription =
      Notifications.addNotificationResponseReceivedListener((response) => {
        void redirectToReminder(response.notification.request.content.data);
      });
    const receivedSubscription =
      typeof Notifications.addNotificationReceivedListener === "function"
        ? Notifications.addNotificationReceivedListener(() => {
            reconcileReminders();
          })
        : null;
    const appStateSubscription = AppState.addEventListener(
      "change",
      (state) => {
        if (state === "active") {
          reconcileReminders();
        }
      },
    );

    return () => {
      responseSubscription.remove();
      receivedSubscription?.remove();
      appStateSubscription.remove();
    };
  }, [onReminderSignal]);
}

export default function RootLayout() {
  const reconcileReminders = useSplitStore((state) => state.reconcileReminders);
  const restoringBackup = useSplitStore((state) => state.restoringBackup === true);
  useNotificationObserver(restoringBackup, reconcileReminders);
  const bootstrap = useSplitStore((state) => state.bootstrap);
  const ready = useSplitStore((state) => state.ready);
  const profileSetupCompleted = useSplitStore((state) => state.profileSetupCompleted);
  const settings = useSplitStore((state) => state.settings);
  const [bootstrapFailed, setBootstrapFailed] = useState(false);
  const [bootstrapErrorMessage, setBootstrapErrorMessage] = useState<
    string | null
  >(null);
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    PublicSans_700Bold,
    PublicSans_900Black,
  });

  useEffect(() => {
    void initializeTelemetry();
    void Promise.resolve(bootstrap()).catch((error) => {
      setBootstrapErrorMessage(reportBootstrapFailure(error, "initial"));
      setBootstrapFailed(true);
    });
  }, [bootstrap]);

  useEffect(() => {
    if (!ready || !profileSetupCompleted || restoringBackup || Platform.OS === "web") return;
    const check = () => {
      const { runAutomaticBackup } = require("../src/features/split/backups") as typeof import("../src/features/split/backups");
      void runAutomaticBackup().catch(() => undefined);
    };
    check();
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") check(); });
    return () => subscription.remove();
  }, [ready, profileSetupCompleted, restoringBackup]);

  useEffect(() => {
    if (fontsLoaded && (ready || bootstrapFailed)) {
      void SplashScreen.hideAsync();
    }
  }, [bootstrapFailed, fontsLoaded, ready]);

  if (!fontsLoaded) {
    return null;
  }

  if (!ready && !bootstrapFailed) {
    return null;
  }

  if (bootstrapFailed) {
    const fallbackSettings = getDefaultTranslationSettings(getDeviceLocale());
    const translateFallback = (key: Parameters<typeof t>[0]) =>
      translateWithSettings(fallbackSettings, key);
    return (
      <AppThemeProvider>
        <LocalizationProvider
          language={fallbackSettings.language}
        >
          <StatusBar
            style="dark"
            backgroundColor={PALETTE.surface}
            translucent={false}
          />
          <View style={{ flex: 1, backgroundColor: PALETTE.surface, paddingHorizontal: 24, justifyContent: "center" }}>
            <View style={{ gap: 20 }}>
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 28, fontWeight: "900", color: PALETTE.onSurface, letterSpacing: -1 }}>
                  {translateFallback("app.error.openTitle")}
                </Text>
                <Text style={{ fontSize: 15, lineHeight: 22, color: PALETTE.onSurfaceVariant }}>
                  {translateFallback("app.error.openDescription")}
                </Text>
                {bootstrapErrorMessage ? (
                  <Text
                    selectable
                    style={{ fontSize: 12, lineHeight: 18, color: PALETTE.onSurfaceVariant }}
                  >
                    Diagnostic: {bootstrapErrorMessage}
                  </Text>
                ) : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={translateFallback("app.error.retryA11y")}
                style={{
                  minHeight: 56,
                  borderRadius: 24,
                  justifyContent: "center",
                  alignItems: "center",
                  backgroundColor: PALETTE.primary,
                }}
                onPress={() => {
                  setBootstrapFailed(false);
                  setBootstrapErrorMessage(null);
                  void Promise.resolve(bootstrap()).catch((error) => {
                    setBootstrapErrorMessage(
                      reportBootstrapFailure(error, "retry"),
                    );
                    setBootstrapFailed(true);
                  });
                }}
              >
                <Text style={{ fontSize: 17, fontWeight: "700", color: PALETTE.onPrimary }}>
                  {translateFallback("app.error.retry")}
                </Text>
              </Pressable>
            </View>
          </View>
        </LocalizationProvider>
      </AppThemeProvider>
    );
  }

  const resolvedTranslationSettings = {
    ...getDefaultTranslationSettings(getDeviceLocale()),
    language: settings?.language ?? getDefaultTranslationSettings(getDeviceLocale()).language,
  };

  return (
    <AppThemeProvider>
      <LocalizationProvider
        language={resolvedTranslationSettings.language}
      >
        <StatusBar
          style="dark"
          backgroundColor={PALETTE.surface}
          translucent={false}
        />
        <WhatsNewProvider>
          <Stack screenOptions={{ headerShown: false, freezeOnBlur: true }} />
          <ProfileSetupGate />
        </WhatsNewProvider>
      </LocalizationProvider>
    </AppThemeProvider>
  );
}
