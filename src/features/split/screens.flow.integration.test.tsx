import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import {
  Alert,
  BackHandler,
  Keyboard,
  Linking,
  Platform,
  Share,
  StyleSheet,
  TextInput,
} from "react-native";
import * as domain from "../../domain";
import {
  applyDefaultStorePreviews,
  buildRecordFixture,
  buildStoreFixture,
  setStoreSettingsFixture,
  createRouterMocks,
} from "./integrationTestUtils";
import { screenStyles } from "./screens/shared/styles";
import { PALETTE } from "../../theme/palette";
import { getDeviceLocale } from "../../lib/device";

import {
  AssignItemScreen,
  HomeScreen,
  ItemsScreen,
  OverviewScreen,
  ParticipantsScreen,
  PasteImportScreen,
  PayerScreen,
  ReviewScreen,
  ResultsScreen,
  SetupScreen,
  SplitItemScreen,
} from "./screens";

const { mockPush, mockBack, mockReplace, mockDismissTo } = createRouterMocks();
const mockSetStringAsync = jest.fn(async (..._args: any[]) => undefined);
const mockOpenURL = jest.fn(async (..._args: any[]) => undefined);
const mockOpenApplication = jest.fn(async (..._args: any[]) => undefined);
const mockAiHandoverOpen = jest.fn(async (..._args: any[]) => ({
  opened: false,
  promptPrefilled: false,
  imageAttached: false,
}));
const mockShare = jest.fn(async (..._args: any[]) => undefined);
const mockAlert = jest.fn();
const mockTrackEvent = jest.fn(async (..._args: any[]) => undefined);
const mockRecordError = jest.fn();
const mockRememberItemOrigins = jest.fn();
const mockFetchExchangeRate = jest.fn(async (..._args: any[]) => ({
  rate: 1.1,
  source: "auto" as const,
}));
const mockTrackSplitFlowStarted = jest.fn(async (..._args: any[]) => undefined);
const mockTrackSplitStepCompleted = jest.fn(
  async (..._args: any[]) => undefined,
);
const mockTrackItemSplitModeUsedOnce = jest.fn(
  async (..._args: any[]) => undefined,
);
const mockTrackSplitTagsUsed = jest.fn(async (..._args: any[]) => undefined);
const mockInvoiceCopy = jest.fn(async (_paths: { from: string; to: string }) => undefined);
const mockPreventRemove = jest.fn();
const mockRequestCameraPermissionsAsync = jest.fn(async () => ({
  granted: true,
}));
const mockRequestMediaLibraryPermissionsAsync = jest.fn(async () => ({
  granted: true,
}));
const mockLaunchCameraAsync = jest.fn(async () => ({
  canceled: true,
  assets: [],
}));
const mockLaunchImageLibraryAsync = jest.fn(async () => ({
  canceled: true,
  assets: [],
}));

let mockStoreState: any;
const originalPlatformOsDescriptor = Object.getOwnPropertyDescriptor(
  Platform,
  "OS",
);

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => require("react").useEffect(callback, [callback]),
  router: {
    push: (value: any) => mockPush(value),
    back: () => mockBack(),
    replace: (value: any) => mockReplace(value),
    dismissTo: (value: any) => mockDismissTo(value),
  },
}));

jest.mock("@react-navigation/native", () => ({
  usePreventRemove: (prevent: boolean) => mockPreventRemove(prevent),
}));

jest.mock("./screens/shared/InvoicePhotoField", () => ({
  InvoicePhotoField: ({ onChange, disabled }: { onChange: (photo: object) => void; disabled: boolean }) => {
    const { Pressable, Text } = require("react-native");
    return <Pressable disabled={disabled} onPress={() => onChange({ uri: "file:///picked.jpg", name: "picked.jpg", size: 100 })}><Text>Pick QA photo</Text></Pressable>;
  },
}));

jest.mock("./screens/flow/scanFrequentFriends", () => ({
  scanFrequentFriends: jest.fn(async (options: any) => require("./screens/shared/participantUtils").getFrequentFriends(
    mockStoreState.records, options.activeDraftId, options.ownerName,
    { people: options.people, ownerPersonId: options.ownerPersonId },
  )),
}));

jest.mock("expo-clipboard", () => ({
  setStringAsync: (value: string) => mockSetStringAsync(value),
}));

jest.mock("expo-intent-launcher", () => ({
  openApplication: (packageName: string) => mockOpenApplication(packageName),
}));

jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///app/files/",
  copyAsync: (paths: { from: string; to: string }) => mockInvoiceCopy(paths),
  makeDirectoryAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
}));

jest.mock("expo-image-manipulator", () => ({
  manipulateAsync: jest.fn(async () => ({ uri: "file:///cache/converted.jpg" })),
  SaveFormat: { JPEG: "jpeg" },
}));

jest.mock("../../../modules/ai-handover/src", () => ({
  AiHandover: {
    open: (...args: any[]) => mockAiHandoverOpen(...args),
  },
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: () => mockRequestCameraPermissionsAsync(),
  requestMediaLibraryPermissionsAsync: () =>
    mockRequestMediaLibraryPermissionsAsync(),
  launchCameraAsync: () => mockLaunchCameraAsync(),
  launchImageLibraryAsync: () => mockLaunchImageLibraryAsync(),
}));

jest.mock("../../lib/telemetry", () => ({
  trackEvent: (...args: any[]) => mockTrackEvent(...args),
  recordError: (...args: any[]) => mockRecordError(...args),
  rememberItemOrigins: (...args: any[]) => mockRememberItemOrigins(...args),
  trackSplitFlowStarted: (...args: any[]) => mockTrackSplitFlowStarted(...args),
  trackSplitStepCompleted: (...args: any[]) =>
    mockTrackSplitStepCompleted(...args),
  trackSplitTagsUsed: (...args: any[]) => mockTrackSplitTagsUsed(...args),
  trackItemSplitModeUsedOnce: (...args: any[]) =>
    mockTrackItemSplitModeUsedOnce(...args),
  initializeTelemetry: jest.fn(),
}));

jest.mock("../../lib/exchangeRates", () => ({
  fetchExchangeRate: (...args: any[]) => mockFetchExchangeRate(...args),
}));

jest.mock("./store", () => ({
  STEP_ROUTE: {
    1: "setup",
    2: "participants",
    3: "payer",
    4: "items",
    5: "overview",
    6: "results",
  },
  getBackupRevision: () => 0,
  useSplitStore: jest.fn((selector: any) => selector(mockStoreState)),
  getSettlementPreview: jest.fn((record: any) =>
    record
      ? {
          ok: true,
          data: {
            currency: "EUR",
            totalCents: 900,
            itemBreakdown: [
              {
                id: "item-1",
                name: "Groceries",
                splitMode: "even",
                amountCents: 900,
                shares: [
                  { participantId: "ana", amountCents: 300 },
                  { participantId: "bruno", amountCents: 300 },
                  { participantId: "zoe", amountCents: 300 },
                ],
              },
            ],
            people: [
              {
                participantId: "ana",
                name: "Ana",
                isPayer: true,
                paidCents: 900,
                consumedCents: 300,
                netCents: 600,
              },
              {
                participantId: "bruno",
                name: "Bruno",
                isPayer: false,
                paidCents: 0,
                consumedCents: 300,
                netCents: -300,
              },
              {
                participantId: "zoe",
                name: "Zoe",
                isPayer: false,
                paidCents: 0,
                consumedCents: 300,
                netCents: -300,
              },
            ],
            transfers: [],
          },
        }
      : null,
  ),
  getClipboardSummaryPreview: jest.fn((record: any) =>
    record
      ? "Split Bill - Groceries\nAna: paid EUR 9.00 and should get back EUR 6.00."
      : null,
  ),
  getPdfExportPreview: jest.fn((record: any) =>
    record ? { fileName: "split-bill-2026-03-09.pdf" } : null,
  ),
}));

const buildRecord = buildRecordFixture;
const buildStore = buildStoreFixture;

describe("split screens", () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockBack.mockReset();
    mockReplace.mockReset();
    mockSetStringAsync.mockReset();
    mockOpenURL.mockReset();
    mockOpenApplication.mockReset();
    mockAiHandoverOpen.mockReset();
    mockAiHandoverOpen.mockResolvedValue({
      opened: false,
      promptPrefilled: false,
      imageAttached: false,
    });
    mockShare.mockReset();
    mockAlert.mockReset();
    mockTrackEvent.mockReset();
    mockRecordError.mockReset();
    mockRememberItemOrigins.mockReset();
    mockFetchExchangeRate.mockReset();
    mockTrackSplitFlowStarted.mockReset();
    mockTrackSplitStepCompleted.mockReset();
    mockTrackSplitTagsUsed.mockReset();
    mockInvoiceCopy.mockClear();
    mockPreventRemove.mockClear();
    mockTrackItemSplitModeUsedOnce.mockReset();
    mockRequestCameraPermissionsAsync.mockReset();
    mockRequestMediaLibraryPermissionsAsync.mockReset();
    mockLaunchCameraAsync.mockReset();
    mockLaunchImageLibraryAsync.mockReset();
    mockRequestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    mockRequestMediaLibraryPermissionsAsync.mockResolvedValue({
      granted: true,
    });
    mockLaunchCameraAsync.mockResolvedValue({ canceled: true, assets: [] });
    mockLaunchImageLibraryAsync.mockResolvedValue({
      canceled: true,
      assets: [],
    });
    mockFetchExchangeRate.mockResolvedValue({ rate: 1.1, source: "auto" });
    jest
      .spyOn(Alert, "alert")
      .mockImplementation((title?: string, message?: string, buttons?: any) => {
        mockAlert(title, message, buttons);
      });
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    jest
      .spyOn(Linking, "openURL")
      .mockImplementation((url: string) => mockOpenURL(url));
    jest.spyOn(Share, "share").mockImplementation(async (value: any) => {
      mockShare(value);
      return { action: "sharedAction" } as any;
    });
    mockStoreState = buildStore();
    const store = require("./store");
    applyDefaultStorePreviews(store);
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "android",
    });
  });

  afterEach(() => {
    if (originalPlatformOsDescriptor) {
      Object.defineProperty(Platform, "OS", originalPlatformOsDescriptor);
    }
    jest.restoreAllMocks();
  });

  it("renders the setup step and saves split name and currency before continuing", async () => {
    render(<SetupScreen draftId="draft-1" />);
    expect(screen.getByText("New Split")).toBeTruthy();
    fireEvent.changeText(
      screen.getByPlaceholderText("e.g. Weekend groceries"),
      "April groceries",
    );
    fireEvent.press(screen.getByLabelText("Restaurant"));
    fireEvent.press(screen.getByLabelText("Groceries"));
    fireEvent.press(screen.getByLabelText("Currency"));
    fireEvent.press(screen.getByText("US Dollar ($)"));
    await waitFor(() => {
      expect(mockFetchExchangeRate).toHaveBeenCalledWith("USD", "EUR");
      expect(screen.getByLabelText("Exchange rate").props.value).toBe("1.1");
    });
    fireEvent.changeText(screen.getByLabelText("Exchange rate"), "1.2");
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Add Participants"));
    });
    expect(mockStoreState.updateDraftMeta).toHaveBeenCalledWith(
      "April groceries",
      "USD",
      expect.objectContaining({
        rate: 1.2,
        rateSource: "manual",
        sourceCurrency: "USD",
        targetCurrency: "EUR",
      }),
      expect.objectContaining({
        "USD->EUR": expect.objectContaining({
          rate: 1.2,
          rateSource: "manual",
          sourceCurrency: "USD",
          targetCurrency: "EUR",
        }),
      }),
      ["tag-restaurant", "tag-groceries"],
      "2026-04-04",
      null,
      null,
      null,
      "draft-1",
      2,
    );
    expect(mockTrackSplitTagsUsed).toHaveBeenCalledWith({
      tagCount: 2,
      builtInTagCount: 2,
      customTagCount: 0,
    });
    expect(mockStoreState.setStep).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/participants");
  });

  it("blocks leaving setup during the photo copy and split write, then advances once", async () => {
    let finishCopy!: () => void;
    let finishWrite!: () => void;
    mockInvoiceCopy.mockImplementationOnce(() => new Promise((resolve) => { finishCopy = () => resolve(undefined); }));
    mockStoreState.updateDraftMeta.mockImplementationOnce(() => new Promise<void>((resolve) => { finishWrite = resolve; }));
    const backHandler = jest.spyOn(BackHandler, "addEventListener");
    render(<SetupScreen draftId="draft-1" />);
    fireEvent.changeText(screen.getByPlaceholderText("e.g. Weekend groceries"), "Photo test");
    fireEvent.press(screen.getByText("Pick QA photo"));
    const next = screen.getByText("Next: Add Participants");
    await act(async () => {
      fireEvent.press(next);
      fireEvent.press(next);
    });
    expect(mockInvoiceCopy).toHaveBeenCalledTimes(1);
    expect(mockStoreState.updateDraftMeta).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Saving invoice photo…")).toBeDisabled();
    expect(mockPreventRemove).toHaveBeenLastCalledWith(true);
    const systemBack = backHandler.mock.calls.at(-1)![1];
    expect(systemBack()).toBe(true);
    fireEvent.press(screen.getByLabelText("Back"));
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).not.toHaveBeenCalled();

    await act(async () => finishCopy());
    expect(mockStoreState.updateDraftMeta).toHaveBeenCalledTimes(1);
    expect(mockStoreState.updateDraftMeta.mock.calls[0].slice(6)).toEqual([
      expect.stringMatching(/^invoice-photos\//), "picked.jpg", 100, "draft-1", 2,
    ]);
    expect(mockPush).not.toHaveBeenCalled();
    expect(systemBack()).toBe(true);

    await act(async () => finishWrite());
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/participants");
    expect(mockDismissTo).not.toHaveBeenCalled();
    expect(mockPreventRemove).toHaveBeenLastCalledWith(false);
  });

  it("keeps the selected invoice and split name available after a failed save", async () => {
    mockInvoiceCopy.mockRejectedValueOnce(new Error("copy failed"));
    mockStoreState.updateDraftMeta.mockRejectedValueOnce(new Error("write failed"));
    render(<SetupScreen draftId="draft-1" />);
    fireEvent.changeText(screen.getByPlaceholderText("e.g. Weekend groceries"), "Retry photo");
    fireEvent.press(screen.getByText("Pick QA photo"));
    await act(async () => fireEvent.press(screen.getByText("Next: Add Participants")));
    expect(screen.getByText(/Could not save the invoice photo/)).toBeTruthy();
    expect(mockStoreState.updateDraftMeta).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));

    await act(async () => fireEvent.press(screen.getByText("Next: Add Participants")));
    expect(screen.getByText("Please try again.")).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));

    await act(async () => fireEvent.press(screen.getByText("Next: Add Participants")));
    expect(mockInvoiceCopy).toHaveBeenCalledTimes(3);
    expect(mockStoreState.updateDraftMeta.mock.lastCall[0]).toBe("Retry photo");
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("limits split names to 64 characters before saving", async () => {
    render(<SetupScreen draftId="draft-1" />);
    const longName =
      "12345678901234567890123456789012345678901234567890123456789012345";
    fireEvent.changeText(
      screen.getByPlaceholderText("e.g. Weekend groceries"),
      longName,
    );
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Add Participants"));
    });
    expect(mockStoreState.updateDraftMeta).toHaveBeenCalledWith(
      longName.slice(0, 64),
      "EUR",
      undefined,
      {},
      [],
      "2026-04-04",
      null,
      null,
      null,
      "draft-1",
      2,
    );
  });

  it("renders the setup loading state and opens the currency dropdown", async () => {
    mockStoreState.records = [];
    const { rerender } = render(<SetupScreen draftId="draft-1" />);
    expect(screen.getByText("Loading split")).toBeTruthy();

    mockStoreState.records = [buildRecord()];
    rerender(<SetupScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Currency"));
    expect(screen.getAllByText("Euro (€)").length).toBeGreaterThan(0);
    expect(screen.getByText("US Dollar ($)")).toBeTruthy();
  });

  it("keeps the setup CTA disabled when no default or draft currency exists", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      balanceFeatureEnabled: true,
      defaultCurrency: "",
    });
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          currency: "",
        },
      }),
    ];

    render(<SetupScreen draftId="draft-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Add Participants"));
    });
    expect(mockStoreState.updateDraftMeta).not.toHaveBeenCalled();
  });

  it("shows and clears the setup popup when the user tries to continue without a bill name", async () => {
    render(<SetupScreen draftId="draft-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Add Participants"));
    });
    expect(
      screen.getByText("Please give this bill a short name first."),
    ).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));
    expect(
      screen.queryByText("Please give this bill a short name first."),
    ).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText("Next: Add Participants"));
    });
    fireEvent.changeText(
      screen.getByPlaceholderText("e.g. Weekend groceries"),
      "Dinner",
    );
    expect(
      screen.queryByText("Please give this bill a short name first."),
    ).toBeNull();
  });

  it("falls back to defaults when setup metadata is missing on a loaded draft", () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      balanceFeatureEnabled: true,
      defaultCurrency: "GBP",
    });
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          splitName: undefined,
          currency: undefined,
        },
      }),
    ];

    render(<SetupScreen draftId="draft-1" />);
    expect(screen.getByText("British Pound (£)")).toBeTruthy();
  });

  it("routes the setup back and close actions to home and allows choosing a preset currency", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      balanceFeatureEnabled: true,
      defaultCurrency: "GBP",
    });
    render(<SetupScreen draftId="draft-1" />);
    await waitFor(() => {
      expect(mockFetchExchangeRate).toHaveBeenCalledWith("EUR", "GBP");
    });
    fireEvent.press(screen.getByLabelText("Currency"));
    fireEvent.press(screen.getByLabelText(/British Pound/));
    expect(screen.getByText("British Pound (£)")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Back"));
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).toHaveBeenCalledWith("/");
  });

  it("renders participants loading state and participant management", async () => {
    mockStoreState.records = [];
    const { rerender } = render(<ParticipantsScreen draftId="draft-1" />);
    expect(screen.getByText("Loading split")).toBeTruthy();

    mockStoreState.records = [
      buildRecord(),
      buildRecord({
        id: "draft-older",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "elena", name: "Elena" },
            { id: "marcus", name: "Marcus" },
          ],
        },
      }),
    ];
    rerender(<ParticipantsScreen draftId="draft-1" />);
    expect(screen.getByText("Who's splitting?")).toBeTruthy();
    expect(screen.queryByText("Frequent Participants")).toBeNull();
    expect(screen.queryByText("Organizer")).toBeNull();
    expect(screen.getByText("Next: Select Payer")).toBeTruthy();
    expect(screen.getByLabelText("Next: Select Payer")).toBeEnabled();
    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "Maya");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add person"));
    });
    expect(mockStoreState.updateParticipants).toHaveBeenCalled();
    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "Nora");
    await act(async () => {
      fireEvent(screen.getByPlaceholderText("Enter name"), "submitEditing");
    });
    expect(mockStoreState.updateParticipants).toHaveBeenCalledTimes(2);
  });

  it("submits from the add-person button with the keyboard still open", async () => {
    render(<ParticipantsScreen draftId="draft-1" />);
    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "Maya");

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add person"));
    });

    expect(mockStoreState.updateParticipants).toHaveBeenCalledTimes(1);
    const participantUpdater =
      mockStoreState.updateParticipants.mock.calls[0]?.[0];
    expect(participantUpdater).toEqual(expect.any(Function));
    expect(
      participantUpdater([
        { id: "owner", name: "You" },
        { id: "elena", name: "Elena" },
      ]),
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Maya" })]),
    );
  });

  it("dismisses the keyboard and skips participant updates for empty add submissions", async () => {
    render(<ParticipantsScreen draftId="draft-1" />);
    const dismissCallsBefore = (Keyboard.dismiss as jest.Mock).mock.calls
      .length;

    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "   ");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add person"));
    });

    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "   ");
    await act(async () => {
      fireEvent(screen.getByPlaceholderText("Enter name"), "submitEditing");
    });

    expect(mockStoreState.updateParticipants).not.toHaveBeenCalled();
    expect((Keyboard.dismiss as jest.Mock).mock.calls.length).toBe(
      dismissCallsBefore + 2,
    );
  });

  it("opens the requested draft when the active record differs", async () => {
    mockStoreState.records = [buildRecord()];
    mockStoreState.activeRecordId = "other-draft";
    let resolveOpenRecord: ((value: any) => void) | null = null;
    mockStoreState.openRecord = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveOpenRecord = resolve;
        }),
    );

    const { rerender } = render(<ParticipantsScreen draftId="draft-1" />);
    expect(mockStoreState.openRecord).toHaveBeenCalledWith("draft-1", expect.any(Function));
    await act(async () => {
      resolveOpenRecord?.(buildRecord());
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    mockStoreState.records = [buildRecord()];
    rerender(<ParticipantsScreen draftId="draft-1" />);
  });

  it("cleans up pending draft-open requests after a missing draft finishes opening", async () => {
    mockStoreState.records = [];
    mockStoreState.activeRecordId = "other-draft";
    let resolveOpenRecord: ((value: any) => void) | null = null;
    mockStoreState.openRecord = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveOpenRecord = resolve;
        }),
    );

    render(<ParticipantsScreen draftId="draft-1" />);
    expect(mockStoreState.openRecord).toHaveBeenCalledWith("draft-1", expect.any(Function));

    await act(async () => {
      resolveOpenRecord?.(buildRecord());
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  it("saves a new item into the requested draft even when another draft was active", async () => {
    mockStoreState.records = [buildRecord()];
    mockStoreState.activeRecordId = "other-draft";

    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    expect(mockStoreState.openRecord).toHaveBeenCalledWith("draft-1", expect.any(Function));

    fireEvent.changeText(
      screen.getByPlaceholderText("e.g. Truffle Pasta"),
      "Milk",
    );
    fireEvent.changeText(screen.getByPlaceholderText(/0[,.]00/), "2.50");

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.createItem).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Milk",
        price: "2.50",
        category: "General",
      }),
     "draft-1");
  });

  it("handles participants validation and suggestion actions", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [{ id: "elena", name: "Elena" }],
        },
      }),
    ];
    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(screen.queryByText("Almost there")).toBeNull();
    fireEvent.press(screen.getByText("Next: Select Payer"));
    expect(screen.getByText("Almost there")).toBeTruthy();
    expect(
      screen.getByText("Add at least two participants, including the payer."),
    ).toBeTruthy();
    expect(mockStoreState.setStep).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add frequent friend Elena"));
    });
    expect(mockStoreState.updateParticipants).toHaveBeenCalled();
  });

  it("renders fallback initials and empty participant guidance", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "blank", name: "   " }],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    expect(screen.getByText("?")).toBeTruthy();
  });

  it("covers valid continue, duplicate suggestions, blank adds, and participant removal", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          payerParticipantId: "",
          participants: [
            { id: "ana", name: "Ana" },
            { id: "elena", name: "Elena" },
          ],
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "elena-2", name: "Elena" },
            { id: "maya", name: "Maya" },
          ],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    const priorCalls = mockStoreState.updateParticipants.mock.calls.length;
    expect(screen.queryByLabelText("Add frequent friend Elena")).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add frequent friend Maya"));
    });
    expect(mockStoreState.updateParticipants).toHaveBeenCalledTimes(
      priorCalls + 1,
    );

    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "Ana");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add person"));
    });
    expect(mockStoreState.updateParticipants).toHaveBeenCalledTimes(
      priorCalls + 2,
    );

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add person"));
    });
    expect(mockStoreState.updateParticipants).toHaveBeenCalledTimes(
      priorCalls + 2,
    );

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Remove participant Ana"));
    });
    expect(mockStoreState.updateParticipants).toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByText("Next: Select Payer"));
    });
    await waitFor(() => {
      expect(mockStoreState.setStep).toHaveBeenCalledWith(3, "draft-1");
      expect(mockPush).toHaveBeenCalledWith("/split/draft-1/payer");
    });
  });

  it("searches saved people inline and adds the selected person by saved identity", async () => {
    const current = buildRecord({
      values: {
        ...buildRecord().values,
        participants: [{ id: "bruno-local", name: "Bruno" }],
      },
    });
    mockStoreState.records = [current];
    setStoreSettingsFixture(mockStoreState, {
      ...mockStoreState.settings,
      ownerName: "Ana",
      ownerPersonId: "person-ana",
      people: [
        { id: "person-zara", name: "Zara" },
        { id: "person-ana", name: "Ana" },
        { id: "person-amy", name: "Amy" },
        { id: "person-archived", name: "Alfred", archivedAt: "now" },
        { id: "person-bruno", name: "Bruno" },
      ],
    });

    render(<ParticipantsScreen draftId="draft-1" />);
    expect(
      StyleSheet.flatten(
        screen.getByTestId("participant-name-input-shell").props.style,
      ).marginTop,
    ).toBe(-4);
    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "a");
    expect(
      screen.getAllByLabelText(/^Add saved person/).map((result) => result.props.accessibilityLabel),
    ).toEqual([
      "Add saved person Amy",
      "Add saved person Ana (You)",
      "Add saved person Zara",
    ]);

    expect(screen.getByText("Ana (You)")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add saved person Ana (You)"));
    });
    const updateCall = mockStoreState.updateParticipants.mock.calls.at(-1);
    expect(updateCall[0](current.values.participants)).toContainEqual(
      expect.objectContaining({ name: "Ana", personId: "person-ana" }),
    );
    expect(screen.getByPlaceholderText("Enter name").props.value).toBe("");
  });

  it("keeps manual participant entry available when saved people do not match", async () => {
    mockStoreState.people = [
      { id: "person-bruno", name: "Bruno" },
      { id: "person-archived", name: "Nobody", archivedAt: "now" },
    ];
    render(<ParticipantsScreen draftId="draft-1" />);
    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "New Friend");
    expect(
      screen.getByText(
        "No saved person named “New Friend”. Tap + to add them.",
      ),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add person"));
    });
    const updateCall = mockStoreState.updateParticipants.mock.calls.at(-1);
    expect(updateCall[0](buildRecord().values.participants)).toContainEqual(
      expect.objectContaining({ name: "New Friend" }),
    );

    fireEvent.changeText(screen.getByPlaceholderText("Enter name"), "BRUNO");
    expect(screen.queryByLabelText("Add saved person Bruno")).toBeNull();
    expect(
      screen.getByText("This saved person is already in the split."),
    ).toBeTruthy();
  });

  it("shows the participants popup hint after an attempted advance", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "ana", name: "Ana" }],
          payerParticipantId: "",
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    expect(screen.queryByText("Almost there")).toBeNull();
    fireEvent.press(screen.getByText("Next: Select Payer"));
    expect(screen.getByText("Almost there")).toBeTruthy();
    expect(
      screen.getByText("Add at least two participants, including the payer."),
    ).toBeTruthy();
  });

  it("supports the custom participants back header action", () => {
    mockStoreState.records = [
      buildRecord(),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [{ id: "elena", name: "Elena" }],
        },
      }),
    ];
    render(<ParticipantsScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Back"));
    expect(mockReplace).toHaveBeenCalledWith("/split/draft-1/setup");
  });

  it("offers a frequent person found only in unloaded history", async () => {
    const active = buildRecord();
    const historical = buildRecord({ id: "old", values: { ...buildRecord().values, participants: [{ id: "elena", name: "Elena" }] } });
    mockStoreState.records = [active];
    const { getFrequentFriends } = require("./screens/shared/participantUtils");
    require("./screens/flow/scanFrequentFriends").scanFrequentFriends.mockResolvedValueOnce(getFrequentFriends([historical, active], active.id, "Ana"));
    render(<ParticipantsScreen draftId="draft-1" />);
    fireEvent.press(await screen.findByLabelText("Add frequent friend Elena"));
    expect(mockStoreState.updateParticipants).toHaveBeenCalled();
  });

  it("routes the participants close header action to home", () => {
    render(<ParticipantsScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).toHaveBeenCalledWith("/");
  });

  it("always shows the phone owner in frequent friends when not already added and dedupes/caps history suggestions", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [],
          payerParticipantId: "",
        },
      }),
    ];
    const view = render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(screen.queryByText("Frequent Participants")).toBeNull();
    expect(screen.getByLabelText("Add frequent friend Tiago")).toBeTruthy();

    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-newer",
        updatedAt: "2026-04-04T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "sarah", name: "Sarah" },
            { id: "david", name: "David" },
            { id: "maya", name: "Maya" },
            { id: "olivia", name: "Olivia" },
            { id: "peter", name: "Peter" },
            { id: "quinn", name: "Quinn" },
            { id: "rachel", name: "Rachel" },
            { id: "sam", name: "Sam" },
            { id: "uma", name: "Uma" },
          ],
        },
      }),
      buildRecord({
        id: "draft-older",
        updatedAt: "2026-04-03T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "elena", name: "Elena" },
            { id: "marcus", name: "Marcus" },
            { id: "sarah-duplicate", name: "Sarah" },
            { id: "blank", name: "   " },
            { id: "nora", name: "Nora" },
            { id: "oscar", name: "Oscar" },
            { id: "paula", name: "Paula" },
            { id: "ravi", name: "Ravi" },
            { id: "stella", name: "Stella" },
            { id: "zoe", name: "Zoe" },
          ],
        },
      }),
    ];

    view.rerender(<ParticipantsScreen draftId="draft-1" />);
    act(() => require("./archiveChanges").notifyArchiveChange({ type: "invalidate" }));
    await act(async () => {});
    expect(screen.queryByText("Frequent Participants")).toBeNull();
    const labels = Array.from(
      new Set(
        view.UNSAFE_root.findAll(
          (node: any) =>
            typeof node.props.accessibilityLabel === "string" &&
            node.props.accessibilityLabel.startsWith("Add frequent friend "),
        ).map((node: any) => node.props.accessibilityLabel),
      ),
    );
    expect(labels[0]).toBe("Add frequent friend Tiago");
    expect(labels).toHaveLength(15);
    expect(screen.getByText("Tiago")).toBeTruthy();
    expect(screen.getByText("David")).toBeTruthy();
    expect(screen.getByText("Sarah")).toBeTruthy();
    expect(screen.getByText("Elena")).toBeTruthy();
    expect(screen.getByText("Marcus")).toBeTruthy();
    expect(screen.getByText("Sam")).toBeTruthy();
    expect(screen.queryByLabelText("Add frequent friend Stella")).toBeNull();
    expect(screen.queryByLabelText("Add frequent friend Zoe")).toBeNull();
  });

  it("injects the phone owner into frequent friends when missing from history", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "ana", name: "Ana" }],
          payerParticipantId: "",
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(screen.getByLabelText("Add frequent friend Tiago")).toBeTruthy();
  });

  it("skips blank and duplicate names when building frequent friends from history", async () => {
    mockStoreState.records = [
      buildRecord(),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "blank", name: "   " },
            { id: "elena", name: "Elena" },
            { id: "elena-duplicate", name: "Elena" },
            { id: "marcus", name: "Marcus" },
          ],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(screen.getByLabelText("Add frequent friend Elena")).toBeTruthy();
    expect(screen.getByLabelText("Add frequent friend Marcus")).toBeTruthy();
    expect(screen.queryByLabelText("Add frequent friend ")).toBeNull();
  });

  it("orders frequent friends by appearance count, then alphabetical", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "ana", name: "Ana" }],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-count-tie-break-a",
        updatedAt: "2026-04-01T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "bruno-a", name: "Bruno" },
            { id: "clara-a", name: "Clara" },
          ],
        },
      }),
      buildRecord({
        id: "draft-older-alex",
        updatedAt: "2026-04-02T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [{ id: "alex-older", name: "Alex" }],
        },
      }),
      buildRecord({
        id: "draft-count-tie-break-b",
        updatedAt: "2026-04-02T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "clara-b", name: "Clara" },
            { id: "bruno-b", name: "Bruno" },
          ],
        },
      }),
      buildRecord({
        id: "draft-most-recent",
        updatedAt: "2026-04-04T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "zoe", name: "Zoe" },
            { id: "alex", name: "Alex" },
          ],
        },
      }),
      buildRecord({
        id: "draft-oldest-alex",
        updatedAt: "2026-03-30T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [{ id: "alex-oldest", name: "Alex" }],
        },
      }),
    ];

    const view = render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    const labels = Array.from(
      new Set(
        view.UNSAFE_root.findAll(
          (node: any) =>
            typeof node.props.accessibilityLabel === "string" &&
            node.props.accessibilityLabel.startsWith("Add frequent friend "),
        ).map((node: any) => node.props.accessibilityLabel),
      ),
    );

    expect(labels).toEqual([
      "Add frequent friend Alex",
      "Add frequent friend Bruno",
      "Add frequent friend Clara",
      "Add frequent friend Zoe",
    ]);
  });

  it("returns mapped frequent friends without injecting the owner when they already exist in history", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Sarah",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "ana", name: "Ana" }],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history-owner",
        updatedAt: "2026-04-04T09:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "sarah", name: "Sarah" },
            { id: "maria", name: "Maria" },
          ],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(screen.getByLabelText("Add frequent friend Sarah")).toBeTruthy();
    expect(screen.getByLabelText("Add frequent friend Maria")).toBeTruthy();
  });

  it("keeps avatar colors deterministic for the same non-organizer participant across sections", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "adriano", name: "Adriano" }],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "tiago-history", name: "Tiago" },
            { id: "rodrigo", name: "Rodrigo" },
          ],
        },
      }),
    ];

    const { rerender } = render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    const frequentAvatar = screen.getByLabelText(
      "Frequent friend avatar Tiago",
    );
    const frequentColor = StyleSheet.flatten(
      frequentAvatar.props.style,
    ).backgroundColor;

    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [
            { id: "adriano", name: "Adriano" },
            { id: "tiago", name: "Tiago" },
          ],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "tiago-history", name: "Tiago" },
            { id: "rodrigo", name: "Rodrigo" },
          ],
        },
      }),
    ];

    rerender(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    const participantAvatar = screen.getByLabelText("Participant avatar Tiago");

    expect(frequentColor).toBe(
      StyleSheet.flatten(participantAvatar.props.style).backgroundColor,
    );
  });

  it("removes already-selected frequent friends from the suggestion strip", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "tiago", name: "Tiago" }],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "tiago-history", name: "Tiago" },
            { id: "rodrigo", name: "Rodrigo" },
          ],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(screen.queryByLabelText("Add frequent friend Tiago")).toBeNull();
    expect(screen.getByLabelText("Add frequent friend Rodrigo")).toBeTruthy();
  });

  it("returns only history-based frequent friends when the owner name is blank", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [{ id: "maya", name: "Maya" }],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(screen.getByLabelText("Add frequent friend Maya")).toBeTruthy();
    expect(screen.queryByLabelText("Add frequent friend ")).toBeNull();
  });

  it("does not keep the keyboard open after adding a frequent friend", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "ana", name: "Ana" }],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [{ id: "maya", name: "Maya" }],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add frequent friend Maya"));
    });
    expect(Keyboard.dismiss).toHaveBeenCalled();
  });

  it("uses the current owner profile name for frequent participants and owner labels", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago Luiz",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: [],
    });
    mockStoreState.records = [
      buildRecord({
        id: "draft-current",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "owner", name: "You" },
            { id: "bruno", name: "Bruno" },
          ],
          payerParticipantId: "owner",
          items: [],
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "owner", name: "You" },
            { id: "maria", name: "Maria" },
          ],
        },
      }),
    ];

    const { unmount } = render(<ParticipantsScreen draftId="draft-current" />);
    await act(async () => {});
    expect(screen.getByText("Tiago Luiz")).toBeTruthy();
    expect(screen.queryByText(/^You$/)).toBeNull();

    unmount();

    render(<PayerScreen draftId="draft-current" />);
    expect(screen.getByText("Tiago Luiz (You)")).toBeTruthy();
  });

  it("does not treat blank participant names as the owner", () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago Luiz",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: [],
    });
    mockStoreState.records = [
      buildRecord({
        id: "draft-current",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "owner", name: "" },
            { id: "bruno", name: "Bruno" },
          ],
          payerParticipantId: "bruno",
          items: [],
        },
      }),
    ];

    render(<PayerScreen draftId="draft-current" />);
    expect(screen.queryByText("Tiago Luiz (You)")).toBeNull();
  });

  it("ignores blank settlement names when resolving the current owner", () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation(() => ({
      ok: true,
      data: {
        currency: "EUR",
        totalCents: 900,
        itemBreakdown: [],
        people: [
          {
            participantId: "blank",
            name: "",
            isPayer: false,
            paidCents: 0,
            consumedCents: 300,
            netCents: -300,
          },
          {
            participantId: "payer",
            name: "Bruno",
            isPayer: true,
            paidCents: 900,
            consumedCents: 600,
            netCents: 300,
          },
        ],
        transfers: [],
      },
    }));

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago Luiz",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: [],
    });

    render(<HomeScreen />);
    expect(screen.getByTestId("home-balance-owed-title")).toBeTruthy();
  });

  it("falls back to the participant name when the owner setting is blank", () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: [],
    });
    mockStoreState.records = [
      buildRecord({
        id: "draft-current",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "owner", name: "You" },
            { id: "bruno", name: "Bruno" },
          ],
          payerParticipantId: "owner",
          items: [],
        },
      }),
    ];

    render(<PayerScreen draftId="draft-current" />);
    expect(screen.getByText("You (You)")).toBeTruthy();
  });

  it("renders payer selection and continues when valid", async () => {
    render(<PayerScreen draftId="draft-1" />);
    expect(screen.getByText("Next: Add Items")).toBeTruthy();
    expect(screen.queryByText("One payer only")).toBeNull();
    expect(screen.getByLabelText("Next: Add Items")).toBeEnabled();
    fireEvent.press(screen.getByLabelText("Choose payer Bruno"));
    expect(mockStoreState.setPayer).toHaveBeenCalledWith("bruno", "draft-1");
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Add Items"));
    });
    await waitFor(() => {
      expect(mockStoreState.setStep).toHaveBeenCalledWith(4, "draft-1");
      expect(mockPush).toHaveBeenCalledWith("/split/draft-1/items");
    });
  });

  it("uses the saved owner photo inside split flows", () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      ownerProfileImageUri: "file:///owner-photo.png",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: [],
    });

    const { unmount } = render(<PayerScreen draftId="draft-1" />);
    expect(screen.getByLabelText("Payer avatar Ana").props.source).toEqual({
      uri: "file:///owner-photo.png",
    });

    unmount();

    render(<ResultsScreen draftId="draft-1" />);
    expect(screen.getByLabelText("Results avatar Ana").props.source).toEqual({
      uri: "file:///owner-photo.png",
    });
  });

  it("uses the saved owner photo in the frequent participants strip", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      ownerProfileImageUri: "file:///owner-photo.png",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: [],
    });
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [{ id: "bruno", name: "Bruno" }],
          payerParticipantId: "",
        },
      }),
      buildRecord({
        id: "draft-history",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          participants: [
            { id: "owner", name: "Tiago" },
            { id: "maya", name: "Maya" },
          ],
        },
      }),
    ];

    render(<ParticipantsScreen draftId="draft-1" />);
    await act(async () => {});
    expect(
      screen.getByLabelText("Frequent friend avatar Tiago").props.source,
    ).toEqual({ uri: "file:///owner-photo.png" });
  });

  it("alerts when payer is missing", () => {
    mockStoreState.records = [
      buildRecord({
        values: { ...buildRecord().values, payerParticipantId: "" },
      }),
    ];
    render(<PayerScreen draftId="draft-1" />);
    expect(screen.queryByText("Almost there")).toBeNull();
    expect(screen.queryByText("Choose who paid the bill.")).toBeNull();
    fireEvent.press(screen.getByText("Next: Add Items"));
    expect(screen.getByText("Choose who paid the bill.")).toBeTruthy();
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockStoreState.setStep).not.toHaveBeenCalled();
  });

  it("renders the payer loading state", () => {
    mockStoreState.records = [];
    render(<PayerScreen draftId="draft-1" />);
    expect(screen.getByText("Loading split")).toBeTruthy();
  });

  it("routes the payer back header action to participants explicitly", () => {
    render(<PayerScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Back"));
    expect(mockReplace).toHaveBeenCalledWith("/split/draft-1/participants");
  });

  it("routes the payer close header action to home", () => {
    render(<PayerScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).toHaveBeenCalledWith("/");
  });

  it("renders items flow and paste navigation", async () => {
    render(<ItemsScreen draftId="draft-1" />);
    expect(screen.getByText("Add Items")).toBeTruthy();
    expect(screen.getByText("Import with AI")).toBeTruthy();
    expect(screen.queryByText("Fast & accurate")).toBeNull();
    expect(screen.queryByText("Items Added")).toBeNull();
    expect(screen.getByText("Running total")).toBeTruthy();
    expect(screen.getByText("Quick receipt handover via AI.")).toBeTruthy();
    expect(screen.getByLabelText("Open AI import")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Open AI import"));
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/paste");
    fireEvent.press(screen.getByLabelText("Back"));
    expect(mockReplace).toHaveBeenCalledWith("/split/draft-1/payer");
    fireEvent.press(screen.getByText("Groceries"));
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/assign/item-1");
    await act(async () => {
      fireEvent.press(screen.getByText("Add Item Manually"));
    });
    expect(mockStoreState.addItem).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/assign/new");
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).toHaveBeenCalledWith("/");
  });

  it("does not render a scroll hint on the items screen", () => {
    render(<ItemsScreen draftId="draft-1" />);
    expect(screen.queryByTestId("items-scroll-cue-slot")).toBeNull();
    expect(screen.queryByLabelText("Scroll to bottom")).toBeNull();
  });
  test.todo(
    "Re-enable long-press delete integration scenario once the upstream pretty-format RangeError is fixed.",
  );
  it.skip("renders items loading, invalid review, valid review, and long-press delete actions", async () => {
    mockStoreState.records = [];
    const { rerender } = render(<ItemsScreen draftId="draft-1" />);
    expect(screen.getByText("Loading split")).toBeTruthy();

    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], name: "", price: "" }],
        },
      }),
    ];
    rerender(<ItemsScreen draftId="draft-1" />);
    expect(screen.queryByText("Not there yet...")).toBeNull();
    expect(screen.getByLabelText("Next: Split Bill")).toBeDisabled();
    expect(screen.getByText("0 items")).toBeTruthy();
    expect(screen.queryByText("Item 1")).toBeNull();
    fireEvent.press(screen.getByText("Next: Split Bill"));
    expect(screen.queryByText("Almost there")).toBeNull();
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockStoreState.setStep).not.toHaveBeenCalled();

    mockStoreState.records = [buildRecord()];
    rerender(<ItemsScreen draftId="draft-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Split Bill"));
    });
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/overview");

    jest.useFakeTimers();
    fireEvent(screen.getByLabelText("Open item Groceries"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Groceries"));
    expect(screen.getByText("Item deleted")).toBeTruthy();
    expect(screen.queryByLabelText("Open item Groceries")).toBeNull();
    expect(screen.getAllByText("Groceries").length).toBeGreaterThan(0);
    expect(mockStoreState.removeItem).not.toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText("Undo item delete"));
    expect(screen.queryByText("Item deleted")).toBeNull();
    expect(screen.getByLabelText("Open item Groceries")).toBeTruthy();

    fireEvent(screen.getByLabelText("Open item Groceries"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Groceries"));
    await act(async () => {
      jest.advanceTimersByTime(4000);
      await Promise.resolve();
    });
    expect(mockStoreState.removeItem).toHaveBeenCalledWith("item-1", "draft-1");
    expect(screen.queryByText("Item deleted")).toBeNull();
    jest.useRealTimers();
  });

  it("keeps the items overview empty until the user adds an item manually", () => {
    mockStoreState.records = [
      buildRecord({ values: { ...buildRecord().values, items: [] } }),
    ];
    render(<ItemsScreen draftId="draft-1" />);
    expect(mockStoreState.addItem).not.toHaveBeenCalled();
    expect(screen.getByText("0 items")).toBeTruthy();
  });

  it("routes from items straight to review when all visible items are already assigned", async () => {
    render(<ItemsScreen draftId="draft-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Split Bill"));
    });
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/overview");
  });

  it("routes from items into the earliest pending split when an item is still unassigned", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              id: "item-1",
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: false,
                }),
              ),
            },
            {
              ...buildRecord().values.items[0],
              id: "item-2",
              name: "Bread",
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: false,
                }),
              ),
            },
          ],
        },
      }),
    ];

    render(<ItemsScreen draftId="draft-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Split Bill"));
    });
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/split/item-1");
  });

  it("ignores queued item deletions when advancing from items into split", async () => {
    jest.useFakeTimers();
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              id: "item-1",
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: false,
                }),
              ),
            },
            {
              ...buildRecord().values.items[0],
              id: "item-2",
              name: "Bread",
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: false,
                }),
              ),
            },
          ],
        },
      }),
    ];

    render(<ItemsScreen draftId="draft-1" />);
    fireEvent(screen.getByLabelText("Open item Bread"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Bread"));
    expect(screen.queryByLabelText("Delete item Bread")).toBeNull();
    expect(screen.getByText("1 item")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Next: Split Bill"));
    });
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/split/item-1");
    jest.useRealTimers();
  });

  it("commits a queued item deletion after the undo window expires and clears timers on unmount", async () => {
    jest.useFakeTimers();
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              id: "item-1",
              name: "Groceries",
            },
            { ...buildRecord().values.items[0], id: "item-2", name: "Bread" },
          ],
        },
      }),
    ];

    const view = render(<ItemsScreen draftId="draft-1" />);

    fireEvent(screen.getByLabelText("Open item Groceries"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Groceries"));
    expect(screen.getByText("Item deleted")).toBeTruthy();

    fireEvent(screen.getByLabelText("Open item Bread"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Bread"));
    expect(mockStoreState.removeItem).toHaveBeenCalledWith("item-1", "draft-1");
    expect(screen.queryByLabelText("Delete item Bread")).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(4000);
      await Promise.resolve();
    });

    expect(mockStoreState.removeItem).toHaveBeenCalledWith("item-2", "draft-1");
    expect(screen.queryByText("Item deleted")).toBeNull();

    mockStoreState.removeItem.mockClear();
    fireEvent(screen.getByLabelText("Open item Groceries"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Groceries"));
    view.unmount();
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(mockStoreState.removeItem).toHaveBeenCalledWith("item-1", "draft-1");
    jest.useRealTimers();
  });

  it("does not commit a deletion twice when the screen closes during the save", async () => {
    jest.useFakeTimers();
    let finishDelete!: () => void;
    mockStoreState.removeItem.mockImplementationOnce(() => new Promise<void>((resolve) => { finishDelete = resolve; }));
    const view = render(<ItemsScreen draftId="draft-1" />);
    fireEvent(screen.getByLabelText("Open item Groceries"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Groceries"));
    act(() => { jest.advanceTimersByTime(4000); });
    view.unmount();
    expect(mockStoreState.removeItem).toHaveBeenCalledTimes(1);
    expect(mockStoreState.removeItem).toHaveBeenCalledWith("item-1", "draft-1");
    await act(async () => { finishDelete(); await Promise.resolve(); });
    jest.useRealTimers();
  });

  it("lets the user undo an item deletion directly from the items footer", () => {
    jest.useFakeTimers();
    render(<ItemsScreen draftId="draft-1" />);
    fireEvent(screen.getByLabelText("Open item Groceries"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Groceries"));
    fireEvent.press(screen.getByLabelText("Undo item delete"));
    expect(screen.queryByText("Item deleted")).toBeNull();
    expect(mockStoreState.removeItem).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it("renders fallback item copy for visible rows with no name and an invalid amount", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              name: "",
              price: "oops",
              category: "Service",
            },
          ],
        },
      }),
    ];

    render(<ItemsScreen draftId="draft-1" />);
    expect(screen.getByText("Item 1")).toBeTruthy();
    expect(screen.getByText("SERVICE")).toBeTruthy();
    expect(
      screen.getAllByText(/0,00|€0.00|\$0.00|EUR 0.00/).length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Open item Item 1/)).toBeTruthy();
    fireEvent(screen.getByLabelText(/Open item Item 1/), "longPress");
    fireEvent.press(screen.getByLabelText("Delete item Item 1"));
    expect(screen.getByText("Item deleted")).toBeTruthy();
  });

  it("identifies each invalid item and counts items rather than errors", () => {
    const base = buildRecord();
    mockStoreState.records = [buildRecord({ values: { ...base.values, items: [
      { ...base.values.items[0], id: "bad-1", name: "", price: "" },
      { ...base.values.items[0], id: "bad-2", name: "Bread", price: "0" },
    ] } })];
    render(<ItemsScreen draftId="draft-1" />);
    expect(screen.getByText("2 items need attention")).toBeTruthy();
    expect(screen.getByText("Item 1")).toBeTruthy();
    expect(screen.getByLabelText(/Open item Bread/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText(/Open item Bread/));
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/assign/bad-2");
  });

  it("creates a new item from inside the editor route instead of pre-creating it on the items screen", async () => {
    mockStoreState.createItem.mockResolvedValueOnce("created-item-id");
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    expect(screen.getByText("Add Item")).toBeTruthy();
    fireEvent.changeText(
      screen.getByPlaceholderText("e.g. Truffle Pasta"),
      "Soup",
    );
    expect(screen.getByText("Add Item")).toBeTruthy();
    fireEvent.changeText(screen.getByPlaceholderText(/0[,.]00/), "12.50");
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(mockStoreState.createItem).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Soup",
        price: "12.50",
        category: "General",
      }),
     "draft-1");
    expect(mockRememberItemOrigins).toHaveBeenCalledWith(
      "draft-1",
      ["created-item-id"],
      "manual",
    );
    expect(mockTrackEvent).toHaveBeenCalledWith("item_insertion_success", {
      method: "manual",
      item_count: 1,
      provider: "none",
      import_mode: "none",
    });
  });

  it("shows summary rows based on quantity and whether a discount is added", () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    const footer = within(screen.getByTestId("measured-floating-footer"));
    const formatAmount = (cents: number) => domain.formatMoney(cents, "EUR", getDeviceLocale());
    const calculation = `2 × ${formatAmount(1250)} = ${formatAmount(2500)}`;
    fireEvent.changeText(screen.getByLabelText("Item price"), "12.50");
    expect(screen.getByText("Item total")).toBeTruthy();
    expect(screen.queryByText("Subtotal")).toBeNull();
    expect(screen.queryByText("Discount")).toBeNull();
    expect(footer.queryByText(/×/)).toBeNull();

    fireEvent.changeText(screen.getByLabelText("Quantity"), "2");
    expect(footer.getByText("Subtotal")).toBeTruthy();
    expect(footer.getByText(calculation)).toBeTruthy();
    expect(screen.queryByText("Discount")).toBeNull();
    const totalValue = within(screen.getByTestId("item-total-row")).getByText(/25[,.]00/);
    expect(totalValue.props.numberOfLines).toBeUndefined();
    expect(totalValue.props.adjustsFontSizeToFit).toBeUndefined();
    expect(StyleSheet.flatten(totalValue.props.style).textAlign).toBe("right");
    expect(StyleSheet.flatten(screen.getByTestId("item-total-row").props.style).flexWrap).toBe("wrap");

    fireEvent.press(screen.getByLabelText("Add discount"));
    expect(screen.getByText("Subtotal")).toBeTruthy();
    expect(screen.getByText("Discount (0%)")).toBeTruthy();
    expect(within(screen.getByTestId("discount-input-shell")).queryByText("%")).toBeNull();
    fireEvent.changeText(screen.getByLabelText("Discount"), "10");
    expect(screen.getByText("Discount (10%)")).toBeTruthy();
    expect(footer.getByText(calculation)).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Quantity"), "1");
    expect(screen.getByText("Subtotal")).toBeTruthy();
    expect(footer.queryByText(/×/)).toBeNull();
    expect(screen.getByText("Discount (10%)")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("EUR"));
    expect(screen.getByText("Discount (€)")).toBeTruthy();
    const inputShell = within(screen.getByTestId("discount-input-shell"));
    expect(inputShell.queryByText("%")).toBeNull();
    expect(inputShell.queryByText("€")).toBeNull();

    fireEvent.press(screen.getByLabelText("Remove discount"));
    expect(screen.queryByText("Subtotal")).toBeNull();
    expect(screen.queryByText("Discount")).toBeNull();
    expect(screen.getByText("Item total")).toBeTruthy();
  });

  it("edits quantity and discount and shows the item total", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Dinner");
    fireEvent.changeText(screen.getByLabelText("Item price"), "12.50");
    expect(screen.getByLabelText("Quantity").props.value).toBe("1");
    fireEvent.changeText(screen.getByLabelText("Quantity"), "3");
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "10");
    expect(screen.getByText(/33[,.]75/)).toBeTruthy();
    expect(screen.getByText("Subtotal")).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByText("Save Item")); });
    expect(mockStoreState.createItem).toHaveBeenCalledWith(expect.objectContaining({
      name: "Dinner", price: "12.50", quantity: 3,
      discount: { type: "percent", value: "10" },
    }), "draft-1");
  });

  it("caps typed quantity at 99 and disables the increase button", () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Quantity"), "1000");
    expect(screen.getByLabelText("Quantity").props.value).toBe("99");
    const increase = screen.getByLabelText("Increase quantity");
    expect(increase.props.accessibilityState.disabled).toBe(true);
    fireEvent.press(increase);
    expect(screen.getByLabelText("Quantity").props.value).toBe("99");
    fireEvent.press(screen.getByLabelText("Decrease quantity"));
    expect(screen.getByLabelText("Quantity").props.value).toBe("98");
    expect(screen.getByLabelText("Increase quantity").props.accessibilityState.disabled).toBe(false);
  });

  it("explains when the quantity makes an item exceed its value limit", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Dinner");
    fireEvent.changeText(screen.getByLabelText("Item price"), "202000");
    fireEvent.changeText(screen.getByLabelText("Quantity"), "5");
    const errorIcon = screen.getByLabelText("Item value exceeds the maximum. Show error details.");
    fireEvent.press(errorIcon);
    expect(screen.getByText("The maximum value for an item is 1 000 000")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));
    await act(async () => { fireEvent.press(screen.getByText("Save Item")); });
    expect(screen.getByText("The maximum value for an item is 1 000 000")).toBeTruthy();
    expect(mockStoreState.createItem).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));
    fireEvent.changeText(screen.getByLabelText("Quantity"), "4");
    expect(screen.queryByLabelText("Item value exceeds the maximum. Show error details.")).toBeNull();
  });

  it("allows saving an over-limit unit price when its discount lowers the total", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Dinner");
    fireEvent.changeText(screen.getByLabelText("Item price"), "2000000");
    expect(screen.getByLabelText("Item value exceeds the maximum. Show error details.")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.press(screen.getByLabelText("EUR"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "1500000");
    expect(screen.queryByLabelText("Item value exceeds the maximum. Show error details.")).toBeNull();
    expect(screen.getByText(/^(?:€\s*)?500[\s,.]000[,.]00/)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByText("Save Item")); });
    expect(mockStoreState.createItem).toHaveBeenCalledWith(expect.objectContaining({
      price: "2000000.00", discount: { type: "fixed", value: "1500000" },
    }), "draft-1");
  });

  it("keeps the dash for other invalid pricing", () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item price"), "10");
    fireEvent.changeText(screen.getByLabelText("Quantity"), "");
    expect(screen.queryByLabelText("Item value exceeds the maximum. Show error details.")).toBeNull();
    expect(screen.getByText("—")).toBeTruthy();
  });

  it("reports quantity and discount errors independently", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Dinner");
    fireEvent.changeText(screen.getByLabelText("Item price"), "10");
    fireEvent.changeText(screen.getByLabelText("Quantity"), "");
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "abc");
    await act(async () => { fireEvent.press(screen.getByText("Save Item")); });
    expect(screen.getByText("Enter a whole number from 1 to 99 for the quantity.")).toBeTruthy();
    expect(screen.getByText("Enter a discount of zero or more with up to two decimal places.")).toBeTruthy();
  });

  it("formats monetary inputs for the locale while keeping them editable", () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    const formatAmount = (value: number) => new Intl.NumberFormat(getDeviceLocale(), {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    }).format(value);
    const price = screen.getByLabelText("Item price");
    fireEvent.changeText(price, "123456.78");
    fireEvent(price, "blur");
    expect(screen.getByLabelText("Item price").props.value).toBe(formatAmount(123456.78));
    fireEvent(screen.getByLabelText("Item price"), "focus");
    expect(screen.getByLabelText("Item price").props.value).toBe("123456.78");
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.press(screen.getByLabelText("EUR"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "1234.56");
    fireEvent(screen.getByLabelText("Discount"), "blur");
    expect(screen.getByLabelText("Discount").props.value).toBe(formatAmount(1234.56));
    fireEvent(screen.getByLabelText("Discount"), "focus");
    expect(screen.getByLabelText("Discount").props.value).toBe("1234.56");
  });

  it("limits unit price and discount input to two decimal places", () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    const price = screen.getByLabelText("Item price");
    fireEvent.changeText(price, "12.3456");
    expect(screen.getByLabelText("Item price").props.value).toBe("12.34");
    fireEvent.changeText(price, "12,999");
    expect(screen.getByLabelText("Item price").props.value).toBe("12,99");
    fireEvent.changeText(price, "-5.123");
    expect(screen.getByLabelText("Item price").props.value).toBe("-5.12");
    fireEvent.changeText(price, "12.50");
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "10,789");
    expect(screen.getByLabelText("Discount").props.value).toBe("10,78");
    fireEvent.press(screen.getByLabelText("EUR"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "1.999");
    expect(screen.getByLabelText("Discount").props.value).toBe("1.99");
  });

  it("shows a zero placeholder and saves an empty discount as zero", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Dinner");
    fireEvent.changeText(screen.getByLabelText("Item price"), "12.50");
    fireEvent.press(screen.getByLabelText("Add discount"));
    const discount = screen.getByLabelText("Discount");
    expect(discount.props.value).toBe("");
    expect(discount.props.placeholder).toBe("0");
    expect(screen.getByText("Discount (0%)")).toBeTruthy();
    fireEvent(discount, "focus");
    expect(screen.getByLabelText("Discount").props.placeholder).toBe("");
    fireEvent.changeText(screen.getByLabelText("Discount"), "5");
    fireEvent.changeText(screen.getByLabelText("Discount"), "");
    fireEvent(screen.getByLabelText("Discount"), "blur");
    expect(screen.getByLabelText("Discount").props.placeholder).toBe("0");
    await act(async () => { fireEvent.press(screen.getByText("Save Item")); });
    expect(mockStoreState.createItem).toHaveBeenCalledWith(expect.objectContaining({
      discount: { type: "percent", value: "0" },
    }), "draft-1");
  });

  it("clamps negative discounts to zero and allows saving a zero discount", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Dinner");
    fireEvent.changeText(screen.getByLabelText("Item price"), "12.50");
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "-5.25");
    expect(screen.getByLabelText("Discount").props.value).toBe("0");
    expect(screen.getAllByText(/12[,.]50/).length).toBeGreaterThan(0);
    await act(async () => { fireEvent.press(screen.getByText("Save Item")); });
    expect(mockStoreState.createItem).toHaveBeenCalledWith(expect.objectContaining({
      discount: { type: "percent", value: "0" },
    }), "draft-1");
  });

  it("caps discounts when editing the value, switching type, or reducing the subtotal", () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item price"), "12.50");
    fireEvent.changeText(screen.getByLabelText("Quantity"), "3");
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "100,01");
    expect(screen.getByLabelText("Discount").props.value).toBe("100");
    fireEvent.press(screen.getByLabelText("EUR"));
    expect(screen.getByLabelText("Discount").props.value).toBe("37.50");
    fireEvent.changeText(screen.getByLabelText("Discount"), "9999");
    expect(screen.getByLabelText("Discount").props.value).toBe("37.50");
    fireEvent.changeText(screen.getByLabelText("Quantity"), "2");
    expect(screen.getByLabelText("Discount").props.value).toBe("25.00");
    fireEvent.changeText(screen.getByLabelText("Item price"), "10.25");
    expect(screen.getByLabelText("Discount").props.value).toBe("20.50");
  });

  it("removes a discount and restores the total", () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item price"), "10");
    fireEvent.press(screen.getByLabelText("Add discount"));
    fireEvent.changeText(screen.getByLabelText("Discount"), "50");
    fireEvent.press(screen.getByLabelText("Remove discount"));
    expect(screen.getByLabelText("Add discount")).toBeTruthy();
    expect(screen.getAllByText(/10[,.]00/).length).toBeGreaterThan(0);
  });

  it("normalizes a new integer item price before saving", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Water");
    fireEvent.changeText(screen.getByLabelText("Item price"), "1");
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.createItem).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Water",
        price: "1.00",
      }),
     "draft-1");
  });

  it("prompts to merge duplicate manual items and can cancel back to editing", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), " groceries ");
    fireEvent.changeText(screen.getByLabelText("Item price"), "2.50");

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(screen.getByText("Merge with existing item?")).toBeTruthy();
    expect(mockStoreState.createItem).not.toHaveBeenCalled();
    expect(mockStoreState.updateItemField).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByText("Cancel"));
    });

    expect(screen.queryByText("Merge with existing item?")).toBeNull();
    expect(screen.getByDisplayValue(" groceries ")).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    await act(async () => {
      fireEvent.press(screen.getByText("Merge prices"));
    });

    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ price: "11.50" }),
      "draft-1",
    );
    expect(mockStoreState.createItem).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it("blocks editing an existing item into a duplicate name", async () => {
    const baseItem = buildRecord().values.items[0]!;
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            baseItem,
            { ...baseItem, id: "item-2", name: "Bread", price: "2.00" },
          ],
        },
      }),
    ];

    render(<AssignItemScreen draftId="draft-1" itemId="item-2" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), " groceries ");

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.updateItemField).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "This item already exists. Change the name, price, or category.",
      ),
    ).toBeTruthy();
  });

  it("allows editing other fields on a historical duplicate without renaming it", async () => {
    const baseItem = buildRecord().values.items[0]!;
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            baseItem,
            {
              ...baseItem,
              id: "item-2",
              name: " groceries ",
              price: "8.00",
              category: "Bakery",
            },
          ],
        },
      }),
    ];

    render(<AssignItemScreen draftId="draft-1" itemId="item-2" />);
    fireEvent.changeText(screen.getByLabelText("Item price"), "9.00");

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-2",
      expect.objectContaining({ price: "9.00" }),
      "draft-1",
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it("warns and deletes an existing item when a duplicate manual merge reaches zero", async () => {
    const baseItem = buildRecord().values.items[0]!;
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [{ ...baseItem, price: "1.00" }],
        },
      }),
    ];

    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(screen.getByLabelText("Item name"), "Groceries");
    fireEvent.changeText(screen.getByLabelText("Item price"), "-1.00");

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(
      screen.getByText(
        /Groceries is already on this bill at .* After merging, the price would be zero, so the item will be deleted\./,
      ),
    ).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText("Delete item"));
    });

    expect(mockStoreState.updateItemField).not.toHaveBeenCalled();
    expect(mockStoreState.removeItem).toHaveBeenCalledWith("item-1", "draft-1");
    expect(mockTrackEvent).not.toHaveBeenCalledWith(
      "item_insertion_success",
      expect.anything(),
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it("normalizes an existing integer item price before updating", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Item price"), "1");
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ price: "1.00" }),
      "draft-1",
    );
  });

  it("allows item names up to 64 characters before saving", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(
      screen.getByLabelText("Item name"),
      "123456789012345678901234567890",
    );
    fireEvent.changeText(screen.getByPlaceholderText(/0[,.]00/), "4.50");

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.createItem).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "123456789012345678901234567890",
      }),
     "draft-1");
  });

  it("shows General as the default category and lets existing items be deleted from the editor", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("General").props.color).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Delete item"));
    });
    expect(screen.getByText("Delete item?")).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText("Delete item"));
    });

    expect(mockStoreState.removeItem).toHaveBeenCalledWith("item-1", "draft-1");
    expect(mockBack).toHaveBeenCalled();
  });

  it("writes the default General category back when saving an older blank-category item", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], category: "" }],
        },
      }),
    ];

    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ category: "General" }),
      "draft-1",
    );
  });

  it("does not overwrite a chosen category when saving an existing categorized item", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], category: "Produce" }],
        },
      }),
    ];

    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(mockStoreState.updateItemField).not.toHaveBeenCalledWith(
      "item-1",
      "category",
      "General",
    );
  });

  it("does not persist a blank new item when leaving the new-item editor", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Back"));
    });
    expect(mockStoreState.createItem).not.toHaveBeenCalled();
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it("does not persist a blank new item when saving it", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(mockStoreState.createItem).not.toHaveBeenCalled();
    expect(mockTrackEvent).not.toHaveBeenCalled();
    expect(
      screen.getByText("Add an item name before saving this item."),
    ).toBeTruthy();
  });

  it("shows Save Item as visually disabled until name and price are valid but still allows validation on press", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);

    const getSaveButton = () => screen.getByLabelText("Save item");
    const hasDisabledStyle = () => {
      const style = getSaveButton().props.style;
      return (
        Array.isArray(style) &&
        style.includes(screenStyles.participantsContinueButtonDisabled)
      );
    };

    expect(hasDisabledStyle()).toBe(true);

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(
      screen.getByText("Add an item name before saving this item."),
    ).toBeTruthy();
    expect(mockStoreState.createItem).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Water");
      fireEvent.changeText(screen.getByLabelText("Item price"), "0");
    });
    expect(hasDisabledStyle()).toBe(true);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item price"), "2.50");
    });
    expect(hasDisabledStyle()).toBe(false);
  });

  it("does not allow saving a new zero-price item and keeps the editor open", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Water");
      fireEvent.changeText(screen.getByLabelText("Item price"), "0");
    });

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.createItem).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    expect(
      screen.getByText("Add a valid price before saving this item."),
    ).toBeTruthy();
  });

  it("prompts before merging a duplicate manual item", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);

    fireEvent.changeText(screen.getByLabelText("Item name"), "Groceries");
    fireEvent.changeText(screen.getByLabelText("Item price"), "9.00");

    await waitFor(() => {
      expect(screen.getByDisplayValue("Groceries")).toBeTruthy();
      expect(screen.getByDisplayValue("9.00")).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.createItem).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByText("Merge with existing item?")).toBeTruthy();
  });

  it("prompts before discarding a dirty new item from the back button", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Bread");
    });

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Back"));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Discard changes"));
    });

    expect(mockStoreState.removeItem).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it("keeps the dirty new item editor open when discard is canceled", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Bread");
    });

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Back"));
    });

    expect(screen.getByText("Discard changes?")).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Keep editing"));
    });

    expect(screen.queryByLabelText("Delete Item")).toBeNull();
    expect(mockStoreState.removeItem).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("keeps the discard-changes modal open flow reversible without leaving", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="new" />);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Bread");
    });

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Back"));
    });

    expect(screen.getByText("Discard changes?")).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Keep editing"));
    });

    expect(screen.queryByText("Discard changes?")).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("does nothing when item deletion is canceled", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Delete item"));
    });

    await act(async () => {
      fireEvent.press(screen.getByText("Keep item"));
    });

    expect(mockStoreState.removeItem).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("moves from item name to price on submit and dismisses the keyboard from the price submit", () => {
    const focusSpy = jest
      .spyOn(TextInput.prototype, "focus")
      .mockImplementation(() => undefined);
    const dismissSpy = jest
      .spyOn(Keyboard, "dismiss")
      .mockImplementation(() => undefined);

    render(<AssignItemScreen draftId="draft-1" itemId="new" />);

    fireEvent(screen.getByLabelText("Item name"), "submitEditing");
    expect(focusSpy).toHaveBeenCalled();

    fireEvent(screen.getByLabelText("Item price"), "submitEditing");
    expect(dismissSpy).toHaveBeenCalled();
  });

  it("lets a new item be edited locally without mutating the stored draft until save", () => {
    const view = render(<AssignItemScreen draftId="draft-1" itemId="new" />);
    fireEvent.changeText(
      screen.getByPlaceholderText("e.g. Truffle Pasta"),
      "Draftless",
    );
    view.unmount();
    expect(mockStoreState.addItem).not.toHaveBeenCalled();
    expect(mockStoreState.createItem).not.toHaveBeenCalled();
  });

  it("applies pasted import in replace mode and suppresses already-previewed ignored-line notes", async () => {
    mockStoreState.importPastedList = jest.fn(async () => ({
      warningMessages: ["Ignored 1 pasted line."],
      warningCodes: ["ignored-paste-lines"],
      importedCount: 1,
      skippedDuplicateCount: 0,
      importedItemIds: ["item-imported-1"],
    }));
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    expect(screen.getByText("Paste item list")).toBeTruthy();
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "Milk - 3.40",
    );
    expect(screen.getByText("Import preview")).toBeTruthy();
    expect(screen.getByText("Accepted")).toBeTruthy();
    expect(screen.getByText("Total")).toBeTruthy();
    expect(screen.getByText("Ignored")).toBeTruthy();
    fireEvent.press(screen.getByText("Replace"));
    await act(async () => {
      fireEvent.press(screen.getByText("Add & Review Items"));
    });
    expect(mockStoreState.importPastedList).toHaveBeenCalledWith(
      "Milk - 3.40",
      "replace",
     "draft-1");
    expect(mockTrackEvent).toHaveBeenCalledWith("item_insertion_success", {
      method: "ai_handover",
      item_count: 1,
      provider: "chatgpt",
      import_mode: "replace",
    });
    expect(mockRememberItemOrigins).toHaveBeenCalledWith(
      "draft-1",
      ["item-imported-1"],
      "ai_handover",
    );
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it("uses the compact step 2 footer copy", () => {
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));

    expect(screen.getByText("Add & Review Items")).toBeTruthy();
    expect(
      screen.queryByText(/Paste the result from your AI tool/i),
    ).toBeNull();
  });

  it("keeps AI handover footer actions and preview CTA visible across both steps", () => {
    render(<PasteImportScreen draftId="draft-1" />);

    expect(screen.getByText("Copy Prompt & Open AI")).toBeTruthy();
    expect(screen.getByText("I already have the item list")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("I already have the item list"));

    expect(screen.getByText("Import preview")).toBeTruthy();
    expect(screen.getByText("Add & Review Items")).toBeTruthy();
  });

  it("dispatches the Android prompt and advances to step two", async () => {
    mockAiHandoverOpen.mockResolvedValue({
      opened: true,
      promptPrefilled: true,
      imageAttached: false,
    });
    render(<PasteImportScreen draftId="draft-1" />);

    await act(async () => {
      fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
    });

    expect(mockSetStringAsync).toHaveBeenCalledWith(
      expect.stringContaining("Read the uploaded grocery receipt"),
    );
    expect(mockAiHandoverOpen).toHaveBeenCalledWith({
      provider: "chatgpt",
      prompt: expect.stringContaining("Read the uploaded grocery receipt"),
      invoicePhotoUri: null,
    });
    expect(screen.getByText("Paste item list")).toBeTruthy();
  });

  it.each(["unavailable", "rejected"])("retries with text when the image share is %s", async (failure) => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          invoicePhotoUri: "invoice-photos/receipt-1.png",
        },
      }),
    ];
    if (failure === "rejected") {
      mockAiHandoverOpen.mockRejectedValueOnce(new Error("Share failed"));
    } else {
      mockAiHandoverOpen.mockResolvedValueOnce({
        opened: false,
        promptPrefilled: false,
        imageAttached: false,
      });
    }
    mockAiHandoverOpen.mockResolvedValueOnce({
      opened: true,
      promptPrefilled: true,
      imageAttached: false,
    });
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Choose ChatGPT"));
    expect(
      screen.getByText(
        /copies the prompt, opens your selected AI tool, and shares this split's invoice photo when available/i,
      ),
    ).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
    });

    expect(mockAiHandoverOpen).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        invoicePhotoUri: "file:///app/files/invoice-photos/receipt-1.png",
      }),
    );
    expect(mockAiHandoverOpen.mock.calls[1][0]).toMatchObject({
      provider: "chatgpt",
      prompt: expect.any(String),
    });
    expect(mockAiHandoverOpen.mock.calls[1][0]).not.toHaveProperty(
      "invoicePhotoUri",
    );
    expect(mockSetStringAsync).toHaveBeenCalledWith(domain.buildReceiptLlmPrompt());
    expect(mockSetStringAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mockAiHandoverOpen.mock.invocationCallOrder[0],
    );
    expect(mockOpenApplication).not.toHaveBeenCalled();
    expect(
      screen.getByText(/If the prompt isn't in the AI chat.*return to Split Bill/i),
    ).toBeTruthy();
    expect(screen.getByText("Paste item list")).toBeTruthy();
  });

  it("copies the Gemini prompt and shares text only even when a saved photo exists", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          invoicePhotoUri: "invoice-photos/receipt-1.png",
        },
      }),
    ];
    mockAiHandoverOpen.mockResolvedValue({
      opened: true,
      promptPrefilled: false,
      imageAttached: false,
    });
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Choose Gemini"));
    expect(screen.getByText(/Attach your receipt or invoice photo before tapping Send/i)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
    });

    const prompt = domain.buildReceiptLlmPrompt();
    expect(mockSetStringAsync).toHaveBeenCalledWith(prompt);
    expect(mockSetStringAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mockAiHandoverOpen.mock.invocationCallOrder[0],
    );
    expect(mockAiHandoverOpen).toHaveBeenCalledTimes(1);
    expect(mockAiHandoverOpen).toHaveBeenCalledWith({ provider: "gemini", prompt, invoicePhotoUri: null });
    expect(
      screen.getByText(/If the prompt isn't in the AI chat.*take a photo of the receipt/i),
    ).toBeTruthy();
    expect(screen.getByText("Paste item list")).toBeTruthy();
  });

  it.each([
    ["ChatGPT", "chatgpt"],
    ["Claude", "claude"],
  ])("shares the prompt and saved invoice photo with %s on Android", async (label, provider) => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          invoicePhotoUri: "invoice-photos/receipt.png",
        },
      }),
    ];
    mockAiHandoverOpen.mockResolvedValue({
      opened: true,
      promptPrefilled: true,
      imageAttached: true,
    });
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText(`Choose ${label}`));

    expect(
      screen.getByText(/copies the prompt.*invoice photo when available/i),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
    });

    expect(mockAiHandoverOpen).toHaveBeenCalledWith({
      provider,
      prompt: expect.stringContaining("Read the uploaded grocery receipt"),
      invoicePhotoUri:
        "file:///app/files/invoice-photos/receipt.png",
    });
    expect(mockSetStringAsync).toHaveBeenCalledWith(domain.buildReceiptLlmPrompt());
    expect(mockSetStringAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mockAiHandoverOpen.mock.invocationCallOrder[0],
    );
    expect(screen.getByText("Paste item list")).toBeTruthy();
    expect(
      screen.queryByText(/If the prompt isn't in the AI chat/i),
    ).toBeNull();
  });

  it("shows manual prompt and invoice instructions after opening an AI website", async () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "ios",
    });
    render(<PasteImportScreen draftId="draft-1" />);

    expect(
      screen.getByText(/copies the prompt and opens the AI tool/i),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
    });

    expect(mockSetStringAsync).toHaveBeenCalledWith(
      expect.stringContaining("Read the uploaded grocery receipt"),
    );
    expect(mockOpenURL).toHaveBeenCalled();
    expect(mockSetStringAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mockOpenURL.mock.invocationCallOrder[0],
    );
    expect(
      screen.getByText(/If the prompt isn't in the AI chat.*return to Split Bill/i),
    ).toBeTruthy();
    expect(screen.getByText("Paste item list")).toBeTruthy();
  });

  it("disables the AI handover button while dispatch is pending", async () => {
    let resolveHandover!: (result: {
      opened: boolean;
      promptPrefilled: boolean;
      imageAttached: boolean;
    }) => void;
    mockAiHandoverOpen.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveHandover = resolve;
      }),
    );
    render(<PasteImportScreen draftId="draft-1" />);
    const handoverButton = screen.getByText("Copy Prompt & Open AI");

    fireEvent.press(handoverButton);
    fireEvent.press(handoverButton);
    await waitFor(() => expect(mockAiHandoverOpen).toHaveBeenCalledTimes(1));

    await act(async () => {
      resolveHandover({
        opened: true,
        promptPrefilled: true,
        imageAttached: false,
      });
    });

    expect(mockAiHandoverOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Paste item list")).toBeTruthy();
  });
  it("counts duplicate pasted rows as accepted merges in the import preview", () => {
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "Groceries - 9.00",
    );

    expect(screen.getByLabelText("Accepted: 1")).toBeTruthy();
    expect(screen.getByLabelText(/Total:.*9[,.]00/)).toBeTruthy();
    expect(screen.getByLabelText("Ignored: 0")).toBeTruthy();
  });

  it("does not mutate existing item prices while previewing AI handover merges", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              id: "i1",
              name: "I1",
              price: "2.00",
            },
          ],
        },
      }),
    ];

    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "I1 - 1",
    );

    expect(screen.getByLabelText("Accepted: 1")).toBeTruthy();
    expect(screen.getByLabelText(/Total:.*1[,.]00/)).toBeTruthy();
    expect(
      screen.getByText(/Imported .*1[,.]00.* -> merged .*3[,.]00/),
    ).toBeTruthy();
    expect(mockStoreState.records[0].values.items[0].price).toBe("2.00");
  });

  it("shows AI handover merge rows that will delete an item", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              id: "i1",
              name: "I1",
              price: "2.00",
            },
          ],
        },
      }),
    ];

    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "I1 - -2.00",
    );

    expect(screen.getByLabelText("Accepted: 1")).toBeTruthy();
    expect(screen.getByLabelText(/Total:.*-.*2[,.]00/)).toBeTruthy();
    expect(
      screen.getByText(/Imported .*-.*2[,.]00.* cancels existing .*2[,.]00/),
    ).toBeTruthy();
  });

  it("shows repeated AI handover entries using prior same-name preview state", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              id: "i1",
              name: "I1",
              price: "1.00",
            },
          ],
        },
      }),
    ];

    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "I1 -1\nI1 2\nI1 3",
    );

    expect(screen.getByLabelText("Accepted: 3")).toBeTruthy();
    expect(screen.getByLabelText(/Total:.*4[,.]00/)).toBeTruthy();
    expect(
      screen.getByText(/Imported .*-.*1[,.]00.* cancels existing .*1[,.]00/),
    ).toBeTruthy();
    expect(screen.getByText(/Imported .*2[,.]00/)).toBeTruthy();
    expect(
      screen.getByText(/Imported .*3[,.]00.* -> merged .*5[,.]00/),
    ).toBeTruthy();
  });

  it.each([
    ["ChatGPT", "com.openai.chatgpt"],
    ["Claude", "com.anthropic.claude"],
    ["Gemini", "com.google.android.apps.bard"],
  ])(
    "copies the AI prompt, launches %s, and moves to paste step",
    async (providerLabel, packageName) => {
      render(<PasteImportScreen draftId="draft-1" />);

      expect(screen.getByText("Step 1 of 2")).toBeTruthy();
      expect(screen.getByText("Ask AI to read your receipt")).toBeTruthy();
      fireEvent.press(screen.getByLabelText(`Choose ${providerLabel}`));

      await act(async () => {
        fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
      });

      expect(mockSetStringAsync).toHaveBeenCalledWith(
        domain.buildReceiptLlmPrompt(),
      );
      expect(mockOpenApplication).toHaveBeenCalledWith(packageName);
      expect(mockSetStringAsync.mock.invocationCallOrder[0]).toBeLessThan(
        mockAiHandoverOpen.mock.invocationCallOrder[0],
      );
      expect(mockAiHandoverOpen.mock.invocationCallOrder[0]).toBeLessThan(
        mockOpenApplication.mock.invocationCallOrder[0],
      );
      expect(mockOpenURL).not.toHaveBeenCalled();
      expect(screen.getByText(/If the prompt isn't in the AI chat/i)).toBeTruthy();
      expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    },
  );

  it("copies the prompt text from the step 1 prompt card", async () => {
    render(<PasteImportScreen draftId="draft-1" />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Copy prompt text"));
    });

    expect(mockSetStringAsync).toHaveBeenCalledWith(
      domain.buildReceiptLlmPrompt(),
    );
    expect(mockOpenURL).not.toHaveBeenCalled();
  });

  it("shows an alert when the standalone prompt copy fails", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockSetStringAsync.mockRejectedValueOnce(
      new Error("clipboard unavailable"),
    );
    render(<PasteImportScreen draftId="draft-1" />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Copy prompt text"));
    });

    expect(mockAlert).toHaveBeenCalledWith(
      "Could not copy prompt",
      "We could not copy the prompt. Please try again.",
      undefined,
    );
  });

  it("shows an alert when AI handoff launch fails", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockOpenApplication.mockRejectedValueOnce(new Error("no app"));
    mockOpenURL.mockRejectedValueOnce(new Error("no browser"));
    render(<PasteImportScreen draftId="draft-1" />);

    await act(async () => {
      fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
    });

    expect(mockAlert).toHaveBeenCalledWith(
      "Could not open AI import",
      "We could not copy the prompt or open the selected AI tool. Please try again.",
      undefined,
    );
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
  });

  it("falls back to the provider website when native app launch fails", async () => {
    mockOpenApplication.mockRejectedValueOnce(new Error("app missing"));
    render(<PasteImportScreen draftId="draft-1" />);

    fireEvent.press(screen.getByLabelText("Choose Gemini"));

    await act(async () => {
      fireEvent.press(screen.getByText("Copy Prompt & Open AI"));
    });

    expect(mockOpenApplication).toHaveBeenCalledWith(
      "com.google.android.apps.bard",
    );
    expect(mockOpenURL).toHaveBeenCalledWith("https://gemini.google.com/");
    expect(mockOpenApplication.mock.invocationCallOrder[0]).toBeLessThan(
      mockOpenURL.mock.invocationCallOrder[0],
    );
    expect(screen.getByText(/If the prompt isn't in the AI chat/i)).toBeTruthy();
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
  });

  it("shows over-limit AI handover merge rows as skipped in the preview", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              name: "Milk",
              price: "3.50",
            },
          ],
        },
      }),
    ];

    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText(/Bananas - 2\.49/),
      "Bread - 1.00\nMilk - 1000000.00\nCheese - 2.00",
    );

    expect(screen.getByLabelText("Accepted: 2")).toBeTruthy();
    expect(screen.getByLabelText("Ignored: 1")).toBeTruthy();
    expect(
      screen.getByText(
        "Could not merge Milk because the combined amount is too high.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByTestId("import-preview-label-accepted-0").props.children,
    ).toBe("Bread");
    expect(
      screen.getByTestId("import-preview-label-skipped-merge-1").props.children,
    ).toBe("Milk");
    expect(
      screen.getByTestId("import-preview-label-accepted-2").props.children,
    ).toBe("Cheese");
  });

  it("skips invalid existing prices and previews corrections to over-limit totals", () => {
    mockStoreState.records = [buildRecord({ values: { ...buildRecord().values, items: [
      { ...buildRecord().values.items[0], id: "milk", name: "Milk", price: "invalid" },
      { ...buildRecord().values.items[0], id: "bread", name: "Bread", price: "1000001.00" },
    ] } })];
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByText("I already have the item list"));
    fireEvent.changeText(screen.getByPlaceholderText(/Bananas - 2\.49/), "Milk - 1.00\nBread - -2.00");
    expect(screen.getByText("Could not merge Milk because the existing item has invalid pricing. Edit it and try again.")).toBeTruthy();
    expect(screen.getByLabelText("Accepted: 1")).toBeTruthy();
    expect(screen.getByLabelText("Ignored: 1")).toBeTruthy();
  });

  it("covers paste loading and warning-free import flows", async () => {
    mockStoreState.records = [];
    const { rerender } = render(<PasteImportScreen draftId="draft-1" />);
    expect(screen.getByText("Loading split")).toBeTruthy();

    mockStoreState.importPastedList = jest.fn(async () => ({
      warningMessages: [],
      warningCodes: [],
      importedCount: 1,
      skippedDuplicateCount: 0,
      importedItemIds: ["item-imported-2"],
    }));
    mockStoreState.records = [buildRecord()];
    rerender(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    await act(async () => {
      fireEvent.changeText(
        screen.getByPlaceholderText(
          "Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40",
        ),
        "Tea - 1.25",
      );
    });
    expect(screen.getByText("Import preview")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Add & Review Items"));
    });
    expect(mockStoreState.importPastedList).toHaveBeenCalledWith(
      "Tea - 1.25",
      "append",
     "draft-1");
    expect(mockBack).toHaveBeenCalled();
  });

  it("keeps the user on paste import when applying the pasted list fails", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockStoreState.importPastedList = jest.fn(async () => {
      throw new Error("storage write failed");
    });
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "Tea - 1.25",
    );

    await act(async () => {
      fireEvent.press(screen.getByText("Add & Review Items"));
    });

    expect(mockAlert).toHaveBeenCalledWith(
      "Could not import items",
      "We could not import the pasted list. Please try again.",
      undefined,
    );
    expect(mockTrackEvent).not.toHaveBeenCalled();
    expect(mockRecordError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        screen: "PasteImportScreen",
        action: "applyImport",
      }),
    );
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("shows paste status and allows review for an empty import", async () => {
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    expect(screen.getByText("Import preview")).toBeTruthy();
    expect(screen.getByLabelText("Accepted: 0")).toBeTruthy();
    expect(screen.getByLabelText("Ignored: 0")).toBeTruthy();
    const addAndReviewButton = screen.getByLabelText("Add & Review Items");
    const isVisuallyDisabled =
      Array.isArray(addAndReviewButton.props.style) &&
      addAndReviewButton.props.style.includes(
        screenStyles.participantsContinueButtonDisabled,
      );
    expect(isVisuallyDisabled).toBe(false);
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add & Review Items"));
    });
    await waitFor(() => {
      expect(mockAlert).not.toHaveBeenCalled();
      expect(mockStoreState.importPastedList).toHaveBeenCalledWith(
        "",
        "append",
       "draft-1");
      expect(mockBack).toHaveBeenCalled();
    });
  });

  it("shows invalid paste status before review and applies it as a no-op", async () => {
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "not a valid line",
    );
    expect(screen.getByText("Import preview")).toBeTruthy();
    expect(screen.getByText("Accepted")).toBeTruthy();
    expect(screen.getByText("Ignored")).toBeTruthy();
    expect(screen.getByText("Line preview")).toBeTruthy();
    expect(screen.getByText("Missing item price")).toBeTruthy();
    const skippedLabel = screen.getByTestId("import-preview-label-skipped-0");
    expect(skippedLabel.props.children).toBe("not a valid line");
    expect(StyleSheet.flatten(skippedLabel.props.style)).toEqual(
      expect.objectContaining({
        textDecorationColor: PALETTE.danger,
        textDecorationLine: "underline",
      }),
    );
    expect(
      screen.queryByText(
        "Ignored 1 pasted line that did not match the expected format.",
      ),
    ).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Add & Review Items"));
    });
    await waitFor(() => {
      expect(mockBack).toHaveBeenCalled();
      expect(mockAlert).not.toHaveBeenCalled();
      expect(mockStoreState.importPastedList).toHaveBeenCalledWith(
        "not a valid line",
        "append",
       "draft-1");
    });
  });

  it("keeps AI handover line preview rows in pasted order", () => {
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      "Bananas - 2.49\nTotal 2.49\nMilk 3.40",
    );

    expect(
      screen.getByTestId("import-preview-label-accepted-0").props.children,
    ).toBe("Bananas");
    expect(
      screen.getByTestId("import-preview-label-skipped-1").props.children,
    ).toBe("Total 2.49");
    expect(
      screen.getByTestId("import-preview-label-accepted-2").props.children,
    ).toBe("Milk");
  });

  it("shows the item name length reason for long AI handover lines", () => {
    const longName = "B".repeat(65);
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    fireEvent.changeText(
      screen.getByPlaceholderText("Bananas - 2.49\nTomatoes: 1.80\nMilk 3.40"),
      `${longName} - 2.00`,
    );

    expect(screen.getByLabelText("Accepted: 0")).toBeTruthy();
    expect(screen.getByLabelText("Ignored: 1")).toBeTruthy();
    expect(
      screen.getByText("Item name is longer than 64 characters"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("import-preview-label-skipped-0").props.children,
    ).toBe(`${longName} - 2.00`);
  });

  it("routes the paste close header action to home", () => {
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("Back"));
    expect(mockReplace).toHaveBeenCalledWith("/split/draft-1/items");
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).toHaveBeenCalledWith("/");
  });

  it("routes the paste step 2 back header action to step 1", () => {
    render(<PasteImportScreen draftId="draft-1" />);
    fireEvent.press(screen.getByLabelText("I already have the item list"));
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Back"));

    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalledWith("/split/draft-1/items");
  });

  it("renders assign-item variants and triggers metadata actions", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("Edit Item")).toBeTruthy();
    expect(screen.getByText("Category")).toBeTruthy();
    fireEvent.changeText(screen.getByDisplayValue("Groceries"), "Bread");
    fireEvent.changeText(screen.getByLabelText("Item price"), "12.00");
    fireEvent.press(screen.getByLabelText("Choose category Produce"));
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ name: "Bread" }),
      "draft-1",
    );
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ price: "12.00" }),
      "draft-1",
    );
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ category: "Produce" }),
      "draft-1",
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it("renders selected and unselected category chips distinctly and surfaces saved item categories in the list", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], category: "Produce" }],
        },
      }),
    ];

    const itemsView = render(<ItemsScreen draftId="draft-1" />);
    expect(screen.getByText("PRODUCE")).toBeTruthy();

    itemsView.unmount();

    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    const selectedChip = screen.getByLabelText("Choose category Produce");
    const unselectedChip = screen.getByLabelText("Choose category Bakery");
    const selectedText = screen.getByText("Produce");
    const unselectedText = screen.getByText("Bakery");

    expect(
      StyleSheet.flatten(selectedChip.props.style).backgroundColor,
    ).not.toBe(StyleSheet.flatten(unselectedChip.props.style).backgroundColor);
    expect(selectedText.props.color).not.toBe(unselectedText.props.color);
  });

  it("covers assign-item controls for back, close, save, loading, and missing-item branches", async () => {
    const { rerender } = render(
      <AssignItemScreen draftId="draft-1" itemId="item-1" />,
    );
    fireEvent.press(screen.getByLabelText("Back"));
    expect(mockBack).toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).toHaveBeenCalledWith("/");
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(mockBack).toHaveBeenCalled();

    mockStoreState.records = [];
    rerender(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("Loading split")).toBeTruthy();

    mockStoreState.records = [
      buildRecord({ values: { ...buildRecord().values, items: [] } }),
    ];
    rerender(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("Item missing")).toBeTruthy();
  });

  it("does not auto-save existing item edits when backing out and can discard them", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              name: "",
              price: "",
              category: "",
            },
          ],
        },
      }),
    ];

    const { rerender } = render(
      <AssignItemScreen draftId="draft-1" itemId="item-1" />,
    );
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Bread");
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Back"));
    });
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    expect(mockStoreState.updateItemField).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText("Discard changes"));
    });
    expect(mockStoreState.removeItem).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();

    mockStoreState.removeItem.mockClear();
    mockStoreState.updateItemField.mockClear();
    mockBack.mockClear();

    rerender(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });
    expect(mockStoreState.removeItem).not.toHaveBeenCalled();
    expect(
      screen.getByText("Add an item name before saving this item."),
    ).toBeTruthy();
  });

  it("does not allow saving an existing zero-price item and keeps the editor open", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], price: "0" }],
        },
      }),
    ];

    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);

    await act(async () => {
      fireEvent.press(screen.getByText("Save Item"));
    });

    expect(mockStoreState.removeItem).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    expect(
      screen.getByText("Add a valid price before saving this item."),
    ).toBeTruthy();
  });

  it("keeps existing item edits local until save and allows discarding them from back", async () => {
    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Edited");
    });

    expect(mockStoreState.updateItemField).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Back"));
    });

    expect(screen.getByText("Discard changes?")).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Keep editing"));
    });

    expect(screen.queryByText("Discard changes?")).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockStoreState.updateItemField).not.toHaveBeenCalled();
  });

  it("keeps local existing-item edits when the same item record rerenders", async () => {
    const { rerender } = render(
      <AssignItemScreen draftId="draft-1" itemId="item-1" />,
    );

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Item name"), "Local edit");
    });

    mockStoreState.records = [buildRecord()];
    rerender(<AssignItemScreen draftId="draft-1" itemId="item-1" />);

    expect(screen.getByDisplayValue("Local edit")).toBeTruthy();
    expect(mockStoreState.updateItemField).not.toHaveBeenCalled();
  });

  it("renders assign-item fallback copy without split controls", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              name: "",
              price: "",
              splitMode: "even",
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: false,
                }),
              ),
            },
          ],
        },
      }),
    ];

    render(<AssignItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("Edit Item")).toBeTruthy();
    expect(screen.getByPlaceholderText("e.g. Truffle Pasta")).toBeTruthy();
    expect(screen.queryByText("Shares")).toBeNull();
    expect(screen.queryByText("Percent")).toBeNull();
  });

  it("renders split-item loading and missing-item branches", () => {
    mockStoreState.records = [];
    const { rerender } = render(
      <SplitItemScreen draftId="draft-1" itemId="item-1" />,
    );
    expect(screen.getByText("Loading split")).toBeTruthy();

    mockStoreState.records = [
      buildRecord({ values: { ...buildRecord().values, items: [] } }),
    ];
    rerender(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("Item missing")).toBeTruthy();
  });

  it("toggles the compact split-item header based on summary scroll and keeps two-row content mapped", () => {
    const longItemName =
      "Weekend groceries and extras for breakfast and dinner with friends";
    const nextRecord = buildRecord({
      values: {
        ...buildRecord().values,
        items: [
          {
            ...buildRecord().values.items[0],
            name: longItemName,
            category: "Dessert",
          },
        ],
      },
    });
    mockStoreState.records = [nextRecord];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);

    const compactHeader = screen.getByTestId("split-item-compact-header", {
      includeHiddenElements: true,
    });
    const splitSummary = screen.getByTestId("split-item-summary");
    const splitScroll = screen.getByTestId("split-item-scroll");

    expect(compactHeader.props.accessibilityElementsHidden).toBe(true);
    expect(compactHeader.props.importantForAccessibility).toBe(
      "no-hide-descendants",
    );

    act(() => {
      splitSummary.props.onLayout({
        nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 140 } },
      });
    });
    act(() => {
      splitScroll.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 170 },
          layoutMeasurement: { height: 640 },
          contentSize: { height: 1600 },
        },
      });
    });

    expect(screen.getByTestId("split-item-compact-header-row-1")).toBeTruthy();
    expect(screen.getByTestId("split-item-compact-header-row-2")).toBeTruthy();
    expect(
      screen.getByTestId("split-item-compact-header-name").props.children,
    ).toBe(longItemName);
    expect(
      screen.getByTestId("split-item-compact-header-name").props.numberOfLines,
    ).toBe(2);
    expect(
      screen.getByTestId("split-item-compact-header-price").props.children,
    ).toBe(screen.getByTestId("split-item-summary-price").props.children);
    expect(
      screen.getByTestId("split-item-compact-header-category").props.children,
    ).toBe(screen.getByTestId("split-item-summary-category").props.children);
    expect(
      screen.getByTestId("split-item-compact-header", {
        includeHiddenElements: true,
      }).props.accessibilityElementsHidden,
    ).toBe(false);

    act(() => {
      splitScroll.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 112 },
          layoutMeasurement: { height: 640 },
          contentSize: { height: 1600 },
        },
      });
    });

    expect(
      screen.getByTestId("split-item-compact-header", {
        includeHiddenElements: true,
      }).props.accessibilityElementsHidden,
    ).toBe(true);
    expect(
      screen.getByTestId("split-item-compact-header", {
        includeHiddenElements: true,
      }).props.importantForAccessibility,
    ).toBe("no-hide-descendants");
  });
  it("keeps split changes local until confirm, supports even mode controls, and advances to the next item", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: false,
                }),
              ),
            },
            {
              ...buildRecord().values.items[0],
              id: "item-2",
              name: "Bread",
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: false,
                }),
              ),
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.queryByText("Almost there")).toBeNull();
    expect(screen.queryByText("Tap to include")).toBeNull();
    expect(screen.getByLabelText("Skip this item for now")).toBeTruthy();
    expect(mockStoreState.saveItemSplit).not.toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText("Exclude all split participants"));
    fireEvent.press(screen.getByText("Confirm & Split Next"));
    expect(screen.getByText("Almost there")).toBeTruthy();
    expect(
      screen.getByText("Pick at least one person for this item."),
    ).toBeTruthy();
    expect(mockStoreState.saveItemSplit).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));
    expect(screen.queryByText("Almost there")).toBeNull();

    fireEvent.press(screen.getByLabelText("Include all split participants"));
    fireEvent.press(screen.getByLabelText("Toggle even split for Ana"));
    fireEvent.press(screen.getByText("Shares"));
    fireEvent.press(screen.getByText("Even"));
    expect(screen.getAllByText("Tap to include")).toHaveLength(1);
    fireEvent.press(screen.getByLabelText("Back"));
    expect(mockReplace).toHaveBeenCalledWith("/split/draft-1/overview");

    await act(async () => {
      fireEvent.press(screen.getByText("Confirm & Split Next"));
    });
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({
        allocations: expect.arrayContaining([
          expect.objectContaining({
            participantId: "ana",
            evenIncluded: false,
          }),
          expect.objectContaining({
            participantId: "bruno",
            evenIncluded: true,
          }),
        ]),
      }),
     "draft-1");
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/split/item-2");
  });

  it("advances from the selected item to the next pending item in list order", async () => {
    const baseItem = buildRecord().values.items[0];
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...baseItem,
              id: "item-1",
              name: "Apples",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
            {
              ...baseItem,
              id: "item-2",
              name: "Bread",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: true,
              })),
            },
            {
              ...baseItem,
              id: "item-3",
              name: "Cheese",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-2" />);

    await act(async () => {
      fireEvent.press(screen.getByText("Confirm & Split Next"));
    });

    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-2",
      expect.objectContaining({ id: "item-2" }),
     "draft-1");
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/split/item-3");
  });

  it("keeps skipped split items skipped across item routes", async () => {
    const baseItem = buildRecord().values.items[0]!;
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...baseItem,
              id: "item-1",
              name: "Milk",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
            {
              ...baseItem,
              id: "item-2",
              name: "Bread",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
          ],
        },
      }),
    ];

    render(
      <SplitItemScreen
        draftId="draft-1"
        itemId="item-2"
        skippedItemIds={["item-1"]}
      />,
    );

    expect(screen.getByText("Confirm & Review")).toBeTruthy();
    expect(screen.queryByText("Confirm & Split Next")).toBeNull();

    fireEvent.press(screen.getByLabelText("Skip this item for now"));

    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/overview");
  });

  it("excludes previously skipped items after confirming another split", async () => {
    const baseItem = buildRecord().values.items[0]!;
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...baseItem,
              id: "item-1",
              name: "Milk",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
            {
              ...baseItem,
              id: "item-2",
              name: "Bread",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: true,
              })),
            },
            {
              ...baseItem,
              id: "item-3",
              name: "Cheese",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
          ],
        },
      }),
    ];

    render(
      <SplitItemScreen
        draftId="draft-1"
        itemId="item-2"
        skippedItemIds={["item-1"]}
      />,
    );

    await act(async () => {
      fireEvent.press(screen.getByText("Confirm & Split Next"));
    });

    expect(mockPush).toHaveBeenCalledWith(
      "/split/draft-1/split/item-3?skippedItemIds=item-1",
    );
  });

  it("hides the skip action for already assigned split items", () => {
    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);

    expect(screen.queryByLabelText("Skip this item for now")).toBeNull();
  });

  it("skips the current split item once and routes to the next pending item", async () => {
    const baseItem = buildRecord().values.items[0]!;
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...baseItem,
              id: "item-1",
              name: "Milk",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
            {
              ...baseItem,
              id: "item-2",
              name: "Bread",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
            {
              ...baseItem,
              id: "item-3",
              name: "Cheese",
              allocations: baseItem.allocations.map((allocation) => ({
                ...allocation,
                evenIncluded: false,
              })),
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-2" />);

    fireEvent.press(screen.getByLabelText("Skip this item for now"));

    expect(mockStoreState.saveItemSplit).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(
      "/split/draft-1/split/item-3?skippedItemIds=item-2",
    );
  });

  it("supports shares mode editing, reset, close, and review confirmation on the last item", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], splitMode: "shares" }],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("Confirm & Review")).toBeTruthy();
    fireEvent.press(screen.getByText("Percentage"));
    fireEvent.press(screen.getByText("Even"));
    fireEvent.press(screen.getByText("Shares"));
    fireEvent.press(screen.getByLabelText("Increase shares for Ana"));
    fireEvent.press(screen.getByLabelText("Decrease shares for Bruno"));
    fireEvent.press(screen.getByLabelText("Exclude all split participants"));
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
    fireEvent.press(screen.getByLabelText("Include all split participants"));
    expect(screen.getAllByText("1").length).toBeGreaterThan(0);
    fireEvent.press(screen.getByLabelText("Close"));
    expect(mockDismissTo).toHaveBeenCalledWith("/");

    await act(async () => {
      fireEvent.press(screen.getByText("Confirm & Review"));
    });
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ splitMode: "shares" }),
     "draft-1");
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/overview");
  });

  it("uses ALL in shares mode to add one share only to excluded people", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "shares",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "3",
                  percent: "33.34",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "0",
                  percent: "33.33",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "0",
                  percent: "33.33",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.press(screen.getByLabelText("Include all split participants"));
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getAllByText("1").length).toBeGreaterThan(0);
  });

  it("supports percent mode editing, keeps excluded people out, and shows the branded split notice", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "33.34",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "66.66",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent(
      screen.getByLabelText("Percent slider for Ana"),
      "valueChange",
      75,
    );
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "75");
    await waitFor(() => {
      expect(screen.getByText("100%")).toBeTruthy();
    });
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "101");
    await waitFor(() => {
      expect(screen.getByText("Almost there")).toBeTruthy();
      expect(
        screen.getByText(
          "This item is already fully split. Lower someone else's percent first.",
        ),
      ).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "hello");
    await waitFor(() => {
      expect(screen.getByText("Enter a valid percentage.")).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));

    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), " ");
    expect(screen.getByLabelText("Percent for Ana").props.value).toBe(" ");
    fireEvent.press(screen.getByLabelText("Exclude all split participants"));
    expect(screen.getByText("0%")).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "40");
    await waitFor(() => {
      expect(screen.getByText("40%")).toBeTruthy();
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("40");
    });
    expect(screen.getAllByDisplayValue("0").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("0");
    fireEvent.press(screen.getByLabelText("Use remaining percent for Ana"));
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("100");
      expect(screen.getByText("100%")).toBeTruthy();
    });
  });

  it("automatically gives the remaining percent to the other person in a two-person split", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "70");
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("70");
      expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("30");
      expect(screen.getByText("100%")).toBeTruthy();
    });
  });

  it("rebalances the other person when a two-person trailing decimal percent is committed", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "70.");
    expect(screen.getByLabelText("Percent for Ana").props.value).toBe("70.");
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("50");
    fireEvent(screen.getByLabelText("Percent for Ana"), "blur");

    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("70");
      expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("30");
      expect(screen.getByText("100%")).toBeTruthy();
    });
  });

  it("uses ALL to fill only the missing percent across currently excluded people", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.press(screen.getByLabelText("Include all split participants"));
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("50");
      expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("25");
      expect(screen.getByLabelText("Percent for Zoe").props.value).toBe("25");
      expect(screen.getByText("100%")).toBeTruthy();
    });
  });

  it("keeps percent ALL as a no-op when there is no missing space or nobody is excluded", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.press(screen.getByLabelText("Include all split participants"));
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("50");
      expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("50");
      expect(screen.getByLabelText("Percent for Zoe").props.value).toBe("0");
      expect(screen.getByText("100%")).toBeTruthy();
    });
  });

  it("distributes leftover percentage remainders deterministically when ALL fills excluded people", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "33.33",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.press(screen.getByLabelText("Include all split participants"));
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Bruno").props.value).toBe(
        "33.34",
      );
      expect(screen.getByLabelText("Percent for Zoe").props.value).toBe(
        "33.33",
      );
      expect(screen.getByText("100%")).toBeTruthy();
    });
  });

  it("keeps inactive percent participants excluded without changing other assigned people", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "40",
                  percentLocked: true,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "60",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    const { rerender } = render(
      <SplitItemScreen draftId="draft-1" itemId="item-1" />,
    );
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "25");
    expect(screen.getByDisplayValue("25")).toBeTruthy();
    expect(screen.getByDisplayValue("60")).toBeTruthy();
    expect(screen.getByLabelText("Percent for Zoe").props.value).toBe("");

    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "60",
                  percentLocked: true,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    rerender(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "50.5");
    await waitFor(() => {
      expect(screen.getByText("Almost there")).toBeTruthy();
    });
  });

  it("preserves blank excluded percent inputs when nobody else is active", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "40");
    expect(screen.getByDisplayValue("40")).toBeTruthy();
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("");
  });

  it("keeps non-blank excluded percent inputs at zero when active people rebalance", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "40",
                  percentLocked: true,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "60",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "25");
    expect(screen.getByLabelText("Percent for Zoe").props.value).toBe("0");
  });

  it("leaves blank percent entries untouched while editing someone else", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "40",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "",
                  percentLocked: true,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "60",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "25");
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("25");
    });
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("");
    expect(screen.getByLabelText("Percent for Zoe").props.value).toBe("60");
  });

  it("clamps percent sliders to the remaining share instead of erroring", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "40",
                  percentLocked: true,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent(
      screen.getByLabelText("Percent slider for Bruno"),
      "valueChange",
      100,
    );
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("60");
    });
    expect(screen.queryByText("Almost there")).toBeNull();
  });

  it("shows a simple popup when someone tries to add percent after the item is already fully split", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "100",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Bruno"), "10");
    await waitFor(() => {
      expect(
        screen.getByText(
          "This item is already fully split. Lower someone else's percent first.",
        ),
      ).toBeTruthy();
    });
  });

  it("dismisses the keyboard and shows the full-split popup when a percent slider tries to grow with no room left", async () => {
    const dismissSpy = jest
      .spyOn(Keyboard, "dismiss")
      .mockImplementation(() => undefined);
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "47",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "53",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent(
      screen.getByLabelText("Percent slider for Bruno"),
      "valueChange",
      80,
    );
    await waitFor(() => {
      expect(
        screen.getByText(
          "This item is already fully split. Lower someone else's percent first.",
        ),
      ).toBeTruthy();
    });
    expect(dismissSpy).toHaveBeenCalled();
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("53");
  });

  it("shows the generic percent popup when the entered value is too high but the item is not fully split yet", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "40",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "20",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Zoe"), "50");
    await waitFor(() => {
      expect(
        screen.getByText(
          "That number is too high. Lower it or add someone else to share the rest.",
        ),
      ).toBeTruthy();
    });
  });

  it("rejects percent inputs with more than two decimal places", async () => {
    const dismissSpy = jest
      .spyOn(Keyboard, "dismiss")
      .mockImplementation(() => undefined);
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "2.345");
    await waitFor(() => {
      expect(
        screen.getByText("Use no more than 2 decimal places."),
      ).toBeTruthy();
    });
    expect(dismissSpy).toHaveBeenCalled();
    expect(screen.getByLabelText("Percent for Ana").props.value).toBe("0");
  });

  it("accepts comma decimals for percentages and normalizes them to dots", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "2,25");
    await waitFor(() => {
      expect(screen.getByLabelText("Percent for Ana").props.value).toBe("2.25");
    });
    expect(screen.queryByText("Almost there")).toBeNull();
  });

  it("keeps unsaved split values per mode while switching between tabs", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: false,
                  shares: "0",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: false,
                  shares: "0",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: false,
                  shares: "0",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "25");
    expect(screen.getByLabelText("Percent for Ana").props.value).toBe("25");

    fireEvent.press(screen.getByText("Shares"));
    fireEvent.press(screen.getByLabelText("Increase shares for Bruno"));
    expect(screen.getAllByText("1").length).toBeGreaterThan(0);

    fireEvent.press(screen.getByText("Percentage"));
    expect(screen.getByLabelText("Percent for Ana").props.value).toBe("25");
  });

  it("keeps a trailing decimal separator visible while editing percentages", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "2,");
    expect(screen.getByLabelText("Percent for Ana").props.value).toBe("2,");
    fireEvent.changeText(screen.getByLabelText("Percent for Bruno"), "3.");
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("3.");
  });

  it("normalizes trailing decimal separators on percent submit and blur", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Ana"), "12,");
    fireEvent(screen.getByLabelText("Percent for Ana"), "submitEditing");
    expect(screen.getByLabelText("Percent for Ana").props.value).toBe("12");

    fireEvent.changeText(screen.getByLabelText("Percent for Bruno"), "7.");
    fireEvent(screen.getByLabelText("Percent for Bruno"), "blur");
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("7");

    fireEvent.changeText(screen.getByLabelText("Percent for Zoe"), "5");
    fireEvent(screen.getByLabelText("Percent for Zoe"), "blur");
    expect(screen.getByLabelText("Percent for Zoe").props.value).toBe("5");
  });

  it("normalizes trailing decimal separators when confirming a percent split", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "2,",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "98",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    await act(async () => {
      fireEvent.press(screen.getByText("Confirm & Review"));
    });
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({
        allocations: expect.arrayContaining([
          expect.objectContaining({ participantId: "ana", percent: "2" }),
          expect.objectContaining({ participantId: "bruno", percent: "98" }),
        ]),
      }),
     "draft-1");
  });

  it("shows a dedicated message for negative percentage values", async () => {
    const dismissSpy = jest
      .spyOn(Keyboard, "dismiss")
      .mockImplementation(() => undefined);
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "25",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "25",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    fireEvent.changeText(screen.getByLabelText("Percent for Bruno"), "-5");
    await waitFor(() => {
      expect(screen.getByText("Percent can't be negative.")).toBeTruthy();
    });
    fireEvent(screen.getByLabelText("Percent for Bruno"), "blur");
    expect(screen.getByText("Percent can't be negative.")).toBeTruthy();
    expect(dismissSpy).toHaveBeenCalled();
    expect(screen.getByLabelText("Percent for Bruno").props.value).toBe("25");
  });

  it("renders percent split totals with zero percentages and invalid prices as zero allocated", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              price: "oops",
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "100",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("100%")).toBeTruthy();
    expect(
      screen.getAllByText(/Allocated:\s*(0,00|€0.00|\$0.00|EUR 0.00)/).length,
    ).toBeGreaterThan(0);
  });

  it("formats non-integer percent totals without trailing zeros", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "percent",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "1",
                  percent: "67",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "1",
                  percent: "16.5",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "1",
                  percent: "16",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("99.5%")).toBeTruthy();
  });

  it("handles split items that are hidden from the visible list and participants without an allocation", async () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          participants: [
            ...buildRecord().values.participants,
            { id: "mia", name: "Mia" },
          ],
          items: [
            {
              ...buildRecord().values.items[0],
              name: "",
              price: "",
              category: "",
              allocations: buildRecord().values.items[0].allocations,
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getByText("Untitled item")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Confirm & Review"));
    });
    expect(mockStoreState.saveItemSplit).toHaveBeenCalledWith(
      "item-1",
      expect.objectContaining({ id: "item-1" }),
     "draft-1");
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/overview");
  });

  it("renders zero-share summaries and clamps share decrements at zero", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              splitMode: "shares",
              allocations: [
                {
                  participantId: "ana",
                  evenIncluded: true,
                  shares: "0",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "bruno",
                  evenIncluded: true,
                  shares: "0",
                  percent: "50",
                  percentLocked: false,
                },
                {
                  participantId: "zoe",
                  evenIncluded: true,
                  shares: "0",
                  percent: "0",
                  percentLocked: false,
                },
              ],
            },
          ],
        },
      }),
    ];

    render(<SplitItemScreen draftId="draft-1" itemId="item-1" />);
    expect(screen.getAllByText("Total shares").length).toBeGreaterThan(0);
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
    fireEvent.press(screen.getByLabelText("Decrease shares for Ana"));
    expect(mockStoreState.saveItemSplit).not.toHaveBeenCalled();
  });

  it("renders share summaries with invalid prices as zero and shows the even-mode exclusion copy", () => {
    mockStoreState.records = [
      buildRecord({
        values: {
          ...buildRecord().values,
          items: [
            {
              ...buildRecord().values.items[0],
              price: "oops",
              splitMode: "shares",
            },
            {
              ...buildRecord().values.items[0],
              id: "item-even",
              name: "Even item",
              allocations: buildRecord().values.items[0].allocations.map(
                (allocation) => ({
                  ...allocation,
                  evenIncluded: allocation.participantId !== "ana",
                }),
              ),
            },
          ],
        },
      }),
    ];

    const { rerender } = render(
      <SplitItemScreen draftId="draft-1" itemId="item-1" />,
    );
    expect(
      screen.getAllByText(/0,00|€0.00|\$0.00|EUR 0.00/).length,
    ).toBeGreaterThan(0);

    rerender(<SplitItemScreen draftId="draft-1" itemId="item-even" />);
    expect(screen.getAllByText("Tap to include")).toHaveLength(1);
  });

  it("preselects everyone when first switching from shares to even", () => {
    const record = buildRecord();
    const sourceItem = record.values.items[0]!;
    const item = {
      ...sourceItem,
      price: "4.50",
      quantity: 3,
      discount: { type: "fixed" as const, value: "1.50" },
      splitMode: "shares" as const,
      allocations: sourceItem.allocations.map((allocation) => ({ ...allocation, evenIncluded: false })),
    };
    mockStoreState.records = [{ ...record, values: { ...record.values, items: [item] } }];

    render(<SplitItemScreen draftId="draft-1" itemId={item.id} />);
    const footer = () => within(screen.getByTestId("measured-floating-footer"));
    expect(footer().queryByText(/×/)).toBeNull();

    fireEvent.press(screen.getByText("Even"));
    expect(screen.queryByText("Tap to include")).toBeNull();
    const share = domain.formatMoney(400, record.values.currency, getDeviceLocale());
    expect(footer().getByText(`${share}/share`)).toBeTruthy();
    expect(footer().queryByText(/×/)).toBeNull();
  });
});

describe("floating footer layout", () => {
  const getPaddingBottom = (style: any) => {
    const flattened = StyleSheet.flatten(style) ?? {};
    return typeof flattened.paddingBottom === "number"
      ? flattened.paddingBottom
      : 0;
  };

  beforeEach(() => {
    mockStoreState = buildStore();
  });

  it("keeps home content scroll-safe with stacked floating footer measurement", () => {
    render(<HomeScreen />);

    const homeScroll = screen.getByTestId("home-tab-scroll");
    const initialPaddingBottom = getPaddingBottom(
      homeScroll.props.contentContainerStyle,
    );
    expect(initialPaddingBottom).toBeGreaterThan(0);

    fireEvent(screen.getByTestId("stacked-floating-footer"), "layout", {
      nativeEvent: { layout: { height: 320 } },
    });

    const updatedPaddingBottom = getPaddingBottom(
      screen.getByTestId("home-tab-scroll").props.contentContainerStyle,
    );
    expect(updatedPaddingBottom).toBe(336);
  });

  it("keeps items content reachable under the measured floating footer", () => {
    render(<ItemsScreen draftId="draft-1" />);

    const itemsScroll = screen.getByTestId("items-scroll");
    const initialPaddingBottom = getPaddingBottom(
      itemsScroll.props.contentContainerStyle,
    );
    expect(initialPaddingBottom).toBeGreaterThan(0);

    fireEvent(screen.getByTestId("measured-floating-footer"), "layout", {
      nativeEvent: { layout: { height: 280 } },
    });

    const updatedPaddingBottom = getPaddingBottom(
      screen.getByTestId("items-scroll").props.contentContainerStyle,
    );
    expect(updatedPaddingBottom).toBe(296);
  });

  it("updates items bottom inset when footer height changes", () => {
    render(<ItemsScreen draftId="draft-1" />);

    fireEvent(screen.getByTestId("measured-floating-footer"), "layout", {
      nativeEvent: { layout: { height: 140 } },
    });
    expect(
      getPaddingBottom(
        screen.getByTestId("items-scroll").props.contentContainerStyle,
      ),
    ).toBe(156);

    fireEvent(screen.getByTestId("measured-floating-footer"), "layout", {
      nativeEvent: { layout: { height: 220 } },
    });
    expect(
      getPaddingBottom(
        screen.getByTestId("items-scroll").props.contentContainerStyle,
      ),
    ).toBe(236);
  });
});
