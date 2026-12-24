import "@testing-library/jest-native/extend-expect";
import { cleanup } from "@testing-library/react-native";

jest.mock("@react-native-async-storage/async-storage", () => {
  const values = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => { values.set(key, value); },
      removeItem: async (key: string) => { values.delete(key); },
      clear: async () => { values.clear(); },
    },
  };
});

jest.mock("expo-secure-store", () => {
  const values = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
    getItemAsync: async (key: string) => values.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { values.set(key, value); },
    deleteItemAsync: async (key: string) => { values.delete(key); },
    __reset: () => { values.clear(); },
  };
});

beforeEach(async () => {
  const storage = require("@react-native-async-storage/async-storage").default;
  await storage.clear();
  require("expo-secure-store").__reset();
});

jest.mock("expo-notifications", () => {
  const createSubscription = () => ({
    remove: jest.fn(),
  });

  return {
    PermissionStatus: {
      UNDETERMINED: "undetermined",
      DENIED: "denied",
      GRANTED: "granted",
    },
    AndroidImportance: {
      DEFAULT: 3,
    },
    SchedulableTriggerInputTypes: {
      DATE: "date",
    },
    setNotificationHandler: jest.fn(),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponseAsync: jest.fn(async () => undefined),
    addNotificationResponseReceivedListener: jest.fn(() =>
      createSubscription(),
    ),
    addNotificationReceivedListener: jest.fn(() => createSubscription()),
    getPermissionsAsync: jest.fn(async () => ({
      status: "granted",
      granted: true,
    })),
    requestPermissionsAsync: jest.fn(async () => ({
      status: "granted",
      granted: true,
    })),
    setNotificationChannelAsync: jest.fn(async () => undefined),
    scheduleNotificationAsync: jest.fn(async () => "test-notification-id"),
    cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  };
});

jest.mock("expo-linear-gradient", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    LinearGradient: ({ children, ...props }: any) =>
      React.createElement(View, props, children),
  };
});

jest.mock("tamagui", () => {
  const React = require("react");
  const { Text, View } = require("react-native");
  const passthrough = ({ children, ...props }: any) =>
    React.createElement(View, props, children);

  return {
    Paragraph: Text,
    Text,
    XStack: passthrough,
    YStack: passthrough,
    Circle: passthrough,
    TamaguiProvider: ({ children }: any) => children,
    Theme: ({ children }: any) => children,
  };
});

jest.mock("react-native-system-emoji-picker", () => {
  const React = require("react");
  const { Pressable } = require("react-native");

  return {
    SystemEmojiPicker: React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({
        open: jest.fn(),
        dismiss: jest.fn(),
      }));
      return React.createElement(Pressable, {
        accessibilityLabel: "Mock system emoji picker",
        onPress: () => props.onEmojiSelected?.("💳"),
      });
    }),
    useEmojiKeyboard: () => {
      const ref = React.useRef(null);
      return {
        ref,
        open: () => ref.current?.open?.(),
        dismiss: () => ref.current?.dismiss?.(),
      };
    },
  };
});

jest.mock("react-native-wheel-color-picker", () => {
  const React = require("react");
  const { Pressable } = require("react-native");

  return ({ onColorChange, onColorChangeComplete }: any) =>
    React.createElement(Pressable, {
      accessibilityLabel: "Mock color picker",
      onPress: () => {
        onColorChange?.("#3366cc");
        onColorChangeComplete?.("#3366cc");
      },
    });
});

jest.mock("lucide-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");
  const Icon = (props: any) => React.createElement(View, props);

  return {
    SlidersHorizontal: Icon, Layers: Icon, Shield: Icon, Globe: Icon, Volume2: Icon, List: Icon, CircleCheck: Icon, ChartNoAxesColumn: Icon, ChevronLeft: Icon,
    AlertTriangle: Icon,
    Archive: Icon,
    FileArchive: Icon,
    ArchiveRestore: Icon,
    ArrowLeft: Icon,
    ArrowRight: Icon,
    Bell: Icon,
    Briefcase: Icon,
    Bot: Icon,
    Camera: Icon,
    CalendarDays: Icon,
    CalendarClock: Icon,
    LockKeyhole: Icon,
    Clock3: Icon,
    Check: Icon,
    CheckCircle2: Icon,
    ChevronDown: Icon,
    ChevronRight: Icon,
    ClipboardCopy: Icon,
    Coins: Icon,
    Equal: Icon,
    Eye: Icon,
    EllipsisVertical: Icon,
    FileText: Icon,
    FileUp: Icon,
    FileJson: Icon,
    Filter: Icon,
    Folder: Icon,
    Hash: Icon,
    Heart: Icon,
    Home: Icon,
    ImagePlus: Icon,
    Images: Icon,
    Info: Icon,
    Merge: Icon,
    MessageCircle: Icon,
    Minus: Icon,
    Pencil: Icon,
    Plane: Icon,
    Plus: Icon,
    Receipt: Icon,
    ReceiptText: Icon,
    RotateCcw: Icon,
    Settings: Icon,
    Search: Icon,
    Share: Icon,
    Share2: Icon,
    ShoppingCart: Icon,
    Sparkles: Icon,
    Smartphone: Icon,
    Trash2: Icon,
    TriangleAlert: Icon,
    ShieldCheck: Icon,
    Tag: Icon,
    Users: Icon,
    UserRound: Icon,
      UserRoundPen: Icon,
    Utensils: Icon,
    Wallet: Icon,
    Wine: Icon,
    X: Icon,
  };
});

jest.mock("expo-sqlite", () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: jest.fn(async () => undefined),
    getAllAsync: jest.fn(async () => []),
    getFirstAsync: jest.fn(async () => null),
    runAsync: jest.fn(async () => undefined),
  })),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({
    top: 24,
    right: 0,
    bottom: 16,
    left: 0,
  }),
}));

jest.mock("react-native-gesture-handler", () => {
  const React = require("react");
  const { View } = require("react-native");

  return {
    GestureHandlerRootView: ({ children, ...props }: any) =>
      React.createElement(View, props, children),
    Swipeable: ({ children, renderRightActions, ...props }: any) =>
      React.createElement(
        View,
        props,
        children,
        typeof renderRightActions === "function" ? renderRightActions() : null,
      ),
  };
});

jest.mock("@react-native-community/slider", () => {
  const React = require("react");
  const { View } = require("react-native");

  return ({ children, ...props }: any) =>
    React.createElement(View, props, children);
});

jest.mock("@react-native-community/datetimepicker", () => {
  const React = require("react");
  const { View } = require("react-native");
  const DateTimePicker = ({ children, ...props }: any) =>
    React.createElement(View, props, children);

  return {
    __esModule: true,
    default: DateTimePicker,
    DateTimePickerAndroid: {
      open: jest.fn(),
      dismiss: jest.fn(),
    },
  };
});

afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.useRealTimers();
});
