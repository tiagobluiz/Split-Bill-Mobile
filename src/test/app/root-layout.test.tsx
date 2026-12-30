import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

const mockRunAutomaticBackup = jest.fn(async () => undefined);
jest.mock("../../features/split/backups", () => ({
  runAutomaticBackup: () => mockRunAutomaticBackup(),
}));

const mockUseFonts = jest.fn();
const mockListeners = new Set<() => void>();
const mockRouterPush = jest.fn();
let mockBackupRevision = 0;
const mockReadGeneration = jest.fn(async (): Promise<string | null> => null);
jest.mock("../../storage/reminderGeneration", () => ({
  readReminderGeneration: () => mockReadGeneration(),
}));
const mockRecordError = jest.fn();
const mockStack = jest.fn((_props: any) => {
  const { Text } = require("react-native");
  return <Text>stack</Text>;
});
const mockRemoveNotificationSubscription = jest.fn();
const mockGetLastNotificationResponseAsync = jest.fn<Promise<any>, []>(
  async () => null,
);
const mockAddNotificationResponseReceivedListener = jest.fn(
  (_listener?: any) => ({
    remove: mockRemoveNotificationSubscription,
  }),
);

const mockStoreState = {
  ready: false,
  profileSetupCompleted: false,
  restoringBackup: false,
  bootstrap: jest.fn(async () => undefined),
  settings: {
    language: "en", },
};

function notifyStore() {
  mockListeners.forEach((listener) => listener());
}

jest.mock("expo-splash-screen", () => ({
  hideAsync: jest.fn(async () => undefined),
  preventAutoHideAsync: jest.fn(async () => undefined),
}));

jest.mock("@expo-google-fonts/inter", () => ({
  Inter_400Regular: "Inter_400Regular",
  Inter_500Medium: "Inter_500Medium",
  Inter_600SemiBold: "Inter_600SemiBold",
  Inter_700Bold: "Inter_700Bold",
  useFonts: (value: any) => mockUseFonts(value),
}));

jest.mock("@expo-google-fonts/public-sans", () => ({
  PublicSans_700Bold: "PublicSans_700Bold",
  PublicSans_900Black: "PublicSans_900Black",
}));

jest.mock("expo-router", () => ({
  router: {
    push: (value: string) => mockRouterPush(value),
  },
  Stack: (props: any) => mockStack(props),
}));

jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  getLastNotificationResponseAsync: () => mockGetLastNotificationResponseAsync(),
  addNotificationResponseReceivedListener: (listener: (value: any) => void) =>
    mockAddNotificationResponseReceivedListener(listener),
}));

jest.mock("../../theme/provider", () => ({
  AppThemeProvider: ({ children }: { children: any }) => <>{children}</>,
}));

jest.mock("../../features/split/store", () => {
  const React = require("react");

  return {
    getBackupRevision: () => mockBackupRevision,
    useSplitStore: jest.fn((selector: (value: any) => any) =>
      React.useSyncExternalStore(
        (listener: () => void) => {
          mockListeners.add(listener);
          return () => mockListeners.delete(listener);
        },
        () => selector(mockStoreState),
        () => selector(mockStoreState)
      )
    ),
  };
});

jest.mock("../../features/split/screens/home/ProfileSetupGate", () => ({
  ProfileSetupGate: () => null,
}));

jest.mock("../../lib/device", () => ({
  getDeviceLocale: () => "en-US",
}));

jest.mock("../../lib/telemetry", () => ({
  initializeTelemetry: jest.fn(async () => undefined),
  recordError: (...args: any[]) => mockRecordError(...args),
}));

import RootLayout from "../../../app/_layout";

describe("root layout", () => {
  beforeEach(() => {
    const splashScreen = require("expo-splash-screen");
    splashScreen.hideAsync.mockReset();
    mockUseFonts.mockReset();
    mockRouterPush.mockReset();
    mockRecordError.mockReset();
    mockStack.mockClear();
    mockRemoveNotificationSubscription.mockReset();
    mockGetLastNotificationResponseAsync.mockReset();
    mockAddNotificationResponseReceivedListener.mockReset();
    mockGetLastNotificationResponseAsync.mockResolvedValue(null);
    mockAddNotificationResponseReceivedListener.mockReturnValue({
      remove: mockRemoveNotificationSubscription,
    });
    mockListeners.clear();
    mockStoreState.ready = false;
    mockStoreState.profileSetupCompleted = false;
    mockRunAutomaticBackup.mockClear();
    mockStoreState.restoringBackup = false;
    mockBackupRevision = 0;
    mockReadGeneration.mockReset().mockResolvedValue(null);
    mockStoreState.bootstrap.mockReset();
    mockStoreState.bootstrap.mockImplementation(async () => undefined);
  });

  it("checks automatic backups on a ready launch", () => {
    mockStoreState.ready = true;
    mockStoreState.profileSetupCompleted = true;
    mockUseFonts.mockReturnValue([true]);
    render(<RootLayout />);
    expect(mockRunAutomaticBackup).toHaveBeenCalledTimes(1);
  });

  it.each(["ready", "profileSetupCompleted", "restoringBackup"] as const)(
    "delays automatic checks until %s allows them",
    (flag) => {
      mockStoreState.ready = true;
      mockStoreState.profileSetupCompleted = true;
      mockUseFonts.mockReturnValue([true]);
      mockStoreState[flag] = flag === "restoringBackup";
      render(<RootLayout />);
      expect(mockRunAutomaticBackup).not.toHaveBeenCalled();
      act(() => {
        mockStoreState[flag] = flag !== "restoringBackup";
        notifyStore();
      });
      expect(mockRunAutomaticBackup).toHaveBeenCalledTimes(1);
    },
  );

  it("checks again only when returning to the foreground", () => {
    const { AppState } = require("react-native") as typeof import("react-native");
    const alreadyMocked = jest.isMockFunction(AppState.addEventListener);
    const subscriptions = jest.spyOn(AppState, "addEventListener");
    subscriptions.mockClear();
    try {
      mockStoreState.ready = true;
      mockStoreState.profileSetupCompleted = true;
      mockUseFonts.mockReturnValue([true]);
      render(<RootLayout />);
      const listeners = subscriptions.mock.calls
        .filter(([event]) => event === "change")
        .map(([, listener]) => listener as (state: string) => void);
      mockRunAutomaticBackup.mockClear();
      act(() => listeners.forEach((listener) => listener("background")));
      expect(mockRunAutomaticBackup).not.toHaveBeenCalled();
      act(() => listeners.forEach((listener) => listener("active")));
      expect(mockRunAutomaticBackup).toHaveBeenCalledTimes(1);
    } finally {
      if (!alreadyMocked) subscriptions.mockRestore();
    }
  });

  it("boots the store and waits until fonts and state are ready", () => {
    const splashScreen = require("expo-splash-screen");
    mockUseFonts.mockReturnValue([false]);

    const view = render(<RootLayout />);

    expect(splashScreen.preventAutoHideAsync).toHaveBeenCalledTimes(1);
    expect(mockStoreState.bootstrap).toHaveBeenCalledTimes(1);
    expect(view.toJSON()).toBeNull();
  });

  it("renders the stack and hides the splash screen when ready", async () => {
    const splashScreen = require("expo-splash-screen");
    mockStoreState.ready = true;
    mockUseFonts.mockReturnValue([true]);

    render(<RootLayout />);

    expect(screen.getByText("stack")).toBeTruthy();
    expect(mockStack).toHaveBeenCalledWith({
      screenOptions: expect.objectContaining({ headerShown: false }),
    });
    await waitFor(() => {
      expect(splashScreen.hideAsync).toHaveBeenCalledTimes(1);
    });
  });

  it("routes from the latest notification deep link when present", async () => {
    mockStoreState.ready = true;
    mockUseFonts.mockReturnValue([true]);
    mockGetLastNotificationResponseAsync.mockResolvedValue({
      notification: {
        request: {
          content: {
            data: { url: "/split/draft-1/results" },
          },
        },
      },
    });

    render(<RootLayout />);

    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith("/split/draft-1/results");
    });
  });

  it.each([false, true])("defers reminder taps during restore (restore succeeds: %s)", async (succeeds) => {
    mockStoreState.ready = true;
    mockStoreState.restoringBackup = true;
    mockUseFonts.mockReturnValue([true]);
    render(<RootLayout />);
    const listener = mockAddNotificationResponseReceivedListener.mock.calls[0][0];
    if (succeeds) mockBackupRevision++;
    act(() => listener({ notification: { request: { content: { data: { url: "/split/draft-1/results" } } } } }));
    expect(mockRouterPush).not.toHaveBeenCalled();
    act(() => {
      mockStoreState.restoringBackup = false;
      notifyStore();
    });
    if (succeeds) expect(mockRouterPush).not.toHaveBeenCalled();
    else await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith("/split/draft-1/results"));
  });

  it.each(["unchanged", "new revision", "new generation", "unmount", "foreground"])(
    "retries a failed reminder read after restore and validates the tap (%s)",
    async (outcome) => {
      jest.useFakeTimers();
      const { AppState } = require("react-native") as typeof import("react-native");
      const alreadyMocked = jest.isMockFunction(AppState.addEventListener);
      const subscriptions = jest.spyOn(AppState, "addEventListener");
      try {
        mockStoreState.ready = true;
        mockStoreState.restoringBackup = true;
        mockUseFonts.mockReturnValue([true]);
        mockReadGeneration.mockRejectedValueOnce(new Error("Database busy"));
        if (outcome === "foreground") mockReadGeneration.mockRejectedValueOnce(new Error("Still busy"));
        const view = render(<RootLayout />);
        const listener = mockAddNotificationResponseReceivedListener.mock.calls[0][0];
        act(() => listener({ notification: { request: { content: { data: { url: "/split/draft-1/results" } } } } }));
        await act(async () => {
          mockStoreState.restoringBackup = false;
          notifyStore();
        });
        expect(mockReadGeneration).toHaveBeenCalledTimes(1);
        expect(mockRouterPush).not.toHaveBeenCalled();
        if (outcome === "new revision") mockBackupRevision++;
        if (outcome === "new generation") mockReadGeneration.mockResolvedValue("replacement");
        if (outcome === "unmount") view.unmount();
        await act(async () => { jest.advanceTimersByTime(1000); });
        if (outcome === "foreground") {
          expect(mockRouterPush).not.toHaveBeenCalled();
          const resume = subscriptions.mock.calls.at(-1)![1] as (state: "active") => void;
          await act(async () => { resume("active"); });
        }
        const valid = outcome === "unchanged" || outcome === "foreground";
        expect(mockRouterPush).toHaveBeenCalledTimes(valid ? 1 : 0);
        if (valid) expect(mockRouterPush).toHaveBeenCalledWith("/split/draft-1/results");
        if (outcome === "unmount") expect(mockReadGeneration).toHaveBeenCalledTimes(1);
      } finally {
        if (!alreadyMocked) subscriptions.mockRestore();
        jest.useRealTimers();
      }
    },
  );

  it.each(["unchanged", "new revision", "new generation"])(
    "revalidates a queued tap after a second restore interrupts the first read (%s)",
    async (outcome) => {
      mockStoreState.ready = true;
      mockStoreState.restoringBackup = true;
      mockUseFonts.mockReturnValue([true]);
      let finishRead!: (value: string | null) => void;
      const read = new Promise<string | null>((resolve) => { finishRead = resolve; });
      mockReadGeneration.mockReturnValueOnce(read);
      render(<RootLayout />);
      const listener = mockAddNotificationResponseReceivedListener.mock.calls[0][0];
      act(() => listener({ notification: { request: { content: { data: { url: "/split/draft-1/results" } } } } }));
      const setRestoring = (active: boolean) => act(() => {
        mockStoreState.restoringBackup = active;
        notifyStore();
      });
      setRestoring(false);
      expect(mockReadGeneration).toHaveBeenCalledTimes(1);
      setRestoring(true);
      await act(async () => { finishRead(null); await read; });
      expect(mockRouterPush).not.toHaveBeenCalled();
      if (outcome === "new revision") mockBackupRevision++;
      if (outcome === "new generation") mockReadGeneration.mockResolvedValue("replacement");
      await act(async () => { setRestoring(false); });
      expect(mockRouterPush).toHaveBeenCalledTimes(outcome === "unchanged" ? 1 : 0);
      if (outcome === "unchanged") expect(mockRouterPush).toHaveBeenCalledWith("/split/draft-1/results");
    },
  );

  it("ignores a prior installation's notification after relaunch with the same split ID", async () => {
    mockStoreState.ready = true;
    mockUseFonts.mockReturnValue([true]);
    mockReadGeneration.mockResolvedValue("current");
    mockGetLastNotificationResponseAsync.mockResolvedValue({
      notification: { request: { content: { data: { url: "/split/draft-1/results" } } } },
    });
    render(<RootLayout />);
    await waitFor(() => expect(mockReadGeneration).toHaveBeenCalled());
    expect(mockRouterPush).not.toHaveBeenCalled();
    const listener = mockAddNotificationResponseReceivedListener.mock.calls[0][0];
    await act(async () => listener({ notification: { request: { content: {
      data: { url: "/split/draft-1/results", reminderGeneration: "current" },
    } } } }));
    expect(mockRouterPush).toHaveBeenCalledTimes(1);
  });

  it("normalizes absolute notification urls into internal routes", async () => {
    mockStoreState.ready = true;
    mockUseFonts.mockReturnValue([true]);
    mockGetLastNotificationResponseAsync.mockResolvedValue({
      notification: {
        request: {
          content: {
            data: { url: "split-bill-mobile:///split/draft-1/results" },
          },
        },
      },
    });

    render(<RootLayout />);

    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith("/split/draft-1/results");
    });
  });

  it("keeps first segment for host-based notification deep links", async () => {
    mockStoreState.ready = true;
    mockUseFonts.mockReturnValue([true]);
    mockGetLastNotificationResponseAsync.mockResolvedValue({
      notification: {
        request: {
          content: {
            data: {
              url: "split-bill-mobile://split/draft-1/results?from=notif#summary",
            },
          },
        },
      },
    });

    render(<RootLayout />);

    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith(
        "/split/draft-1/results?from=notif#summary",
      );
    });
  });

  it("handles expo-development-client notification urls", async () => {
    mockStoreState.ready = true;
    mockUseFonts.mockReturnValue([true]);
    mockGetLastNotificationResponseAsync.mockResolvedValue({
      notification: {
        request: {
          content: {
            data: { url: "expo-development-client:///" },
          },
        },
      },
    });

    render(<RootLayout />);

    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith("/");
    });
  });

  it("keeps the app in loading state while bootstrap is still in progress", () => {
    mockUseFonts.mockReturnValue([true]);

    const view = render(<RootLayout />);

    expect(view.toJSON()).toBeNull();
    expect(screen.queryByText("We couldn't open Split Bill")).toBeNull();
  });

  it("shows a retry UI when bootstrap fails and retries on demand", async () => {
    mockUseFonts.mockReturnValue([true]);
    mockStoreState.bootstrap
      .mockRejectedValueOnce(new Error("boom"))
      .mockImplementationOnce(async () => {
        mockStoreState.ready = true;
        notifyStore();
      });

    render(<RootLayout />);

    await waitFor(() => {
      expect(screen.getByText("We couldn't open Split Bill")).toBeTruthy();
    });
    expect(screen.getByText("Diagnostic: boom")).toBeTruthy();
    expect(mockRecordError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        area: "bootstrap",
        attempt: "initial",
        message: "boom",
      }),
    );

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Retry app bootstrap"));
    });

    await waitFor(() => {
      expect(screen.getByText("stack")).toBeTruthy();
    });
    expect(mockStoreState.bootstrap).toHaveBeenCalledTimes(2);
  });

  it("keeps the retry UI visible when retry also fails", async () => {
    mockUseFonts.mockReturnValue([true]);
    mockStoreState.bootstrap.mockRejectedValue(new Error("boom"));

    render(<RootLayout />);

    await waitFor(() => {
      expect(screen.getByText("We couldn't open Split Bill")).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Retry app bootstrap"));
    });

    expect(screen.getByText("We couldn't open Split Bill")).toBeTruthy();
    expect(mockRecordError).toHaveBeenLastCalledWith(
      expect.any(Error),
      expect.objectContaining({
        area: "bootstrap",
        attempt: "retry",
        message: "boom",
      }),
    );
  });

  it("normalizes non-error bootstrap failures into a diagnostic message", async () => {
    mockUseFonts.mockReturnValue([true]);
    mockStoreState.bootstrap.mockRejectedValueOnce("string failure");

    render(<RootLayout />);

    await waitFor(() => {
      expect(screen.getByText("Diagnostic: string failure")).toBeTruthy();
    });
    expect(mockRecordError).toHaveBeenCalledWith(
      "string failure",
      expect.objectContaining({
        attempt: "initial",
        message: "string failure",
      }),
    );
  });
});
