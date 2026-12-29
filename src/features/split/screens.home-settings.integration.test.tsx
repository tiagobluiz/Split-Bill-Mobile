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
  FlatList,
  Keyboard,
  Share,
  StyleSheet,
  TextInput,
  ToastAndroid,
} from "react-native";
import * as domain from "../../domain";
import app from "../../../app.json";
import { WhatsNewProvider } from "./screens/home/WhatsNewGate";
import {
  applyDefaultStorePreviews,
  buildRecordFixture,
  buildStoreFixture,
  setStoreSettingsFixture,
  createRouterMocks,
} from "./integrationTestUtils";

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

const { mockPush, mockBack, mockReplace } = createRouterMocks();
const mockSetStringAsync = jest.fn(async (..._args: any[]) => undefined);
const mockShare = jest.fn(async (..._args: any[]) => undefined);
const mockAlert = jest.fn();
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
let mockArchivedRecords: any[] | null = null;

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: any) => require("react").useEffect(callback, [callback]),
  router: {
    push: (value: any) => mockPush(value),
    back: () => mockBack(),
    replace: (value: any) => mockReplace(value),
  },
}));

jest.mock("../../storage/splitList", () => ({
  countSplitTagUsage: jest.fn(async (tagId: string, excludedIds: string[]) => (mockArchivedRecords ?? mockStoreState.records).filter((record: any) => !excludedIds.includes(record.id) && (record.values.tagIds ?? []).includes(tagId)).length),
  listSplitSummaries: jest.fn(async (query: any) => {
    const { compareSplitDates } = require("../../domain/splitDateOrder");
    const records = [...(mockArchivedRecords ?? mockStoreState.records)].filter((record: any) => {
      if (query.excludedId === record.id) return false;
      if (query.status === "settled" && record.status !== "completed") return false;
      if (query.status === "unsettled" && record.status === "completed") return false;
      if (query.eligibleIds && !query.eligibleIds.includes(record.id)) return false;
      const tags = record.values.tagIds ?? [];
      if (query.tagIds?.length && !(query.tagMode === "any" ? query.tagIds.some((tag: string) => tags.includes(tag)) : query.tagIds.every((tag: string) => tags.includes(tag)))) return false;
      return true;
    }).sort((left: any, right: any) => compareSplitDates(left, right, query.order !== "oldest"));
    const offset = query.cursor ? records.findIndex((record: any) => record.id === query.cursor.id) + 1 : 0;
    const page = records.slice(offset, offset + query.limit);
    const summaries = page.map((record: any) => ({ id: record.id, status: record.status, step: record.step, splitName: record.values.splitName, firstItemName: record.values.items[0]?.name ?? "", currency: record.values.currency, tagIds: record.values.tagIds ?? [], splitDate: record.values.splitDate ?? record.createdAt.slice(0, 10), createdAt: record.createdAt, updatedAt: record.updatedAt, completedAt: record.completedAt, splitReminder: record.reminderState?.splitReminder }));
    return { records: summaries, nextCursor: offset + page.length < records.length ? summaries[summaries.length - 1] : null };
  }),
}));

jest.mock("../../storage/records", () => ({
  ...jest.requireActual("../../storage/records"),
  getRecordsByIds: jest.fn(async (ids: string[]) => ids.flatMap((id) => {
    const record = (mockArchivedRecords ?? mockStoreState.records).find((entry: any) => entry.id === id);
    return record ? [record] : [];
  })),
}));

jest.mock("./screens/home/scanHomeBalances", () => ({ scanHomeBalances: jest.fn(async () => []) }));

jest.mock("expo-clipboard", () => ({
  setStringAsync: (value: string) => mockSetStringAsync(value),
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: () => mockRequestCameraPermissionsAsync(),
  requestMediaLibraryPermissionsAsync: () =>
    mockRequestMediaLibraryPermissionsAsync(),
  launchCameraAsync: () => mockLaunchCameraAsync(),
  launchImageLibraryAsync: () => mockLaunchImageLibraryAsync(),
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
  getBackupRevision: jest.fn(() => 0),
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
    require("../../storage/splitList").listSplitSummaries.mockClear();
    require("./screens/home/scanHomeBalances").scanHomeBalances.mockReset().mockResolvedValue([]);
    mockArchivedRecords = null;
    mockPush.mockReset();
    mockBack.mockReset();
    mockReplace.mockReset();
    mockSetStringAsync.mockReset();
    mockShare.mockReset();
    mockAlert.mockReset();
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
    jest
      .spyOn(Alert, "alert")
      .mockImplementation((title?: string, message?: string, buttons?: any) => {
        mockAlert(title, message, buttons);
      });
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    jest.spyOn(Share, "share").mockImplementation(async (value: any) => {
      mockShare(value);
      return { action: "sharedAction" } as any;
    });
    mockStoreState = buildStore();
    mockStoreState.openRecord.mockImplementation(async (id: string) => mockStoreState.records.find((record: any) => record.id === id) ?? null);
    const store = require("./store");
    applyDefaultStorePreviews(store);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders home empty and populated states, and starts a new split", async () => {
    mockStoreState.records = [];
    const { rerender } = render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getByText("No splits yet")).toBeTruthy();
    expect(
      screen.getByText("Your most recent splits will be shown here."),
    ).toBeTruthy();
    expect(screen.getByTestId("home-balance-owed-title")).toBeTruthy();
    expect(screen.getByTestId("home-balance-owe-title")).toBeTruthy();
    expect(screen.getByText("Splits")).toBeTruthy();
    expect(screen.getByText("Settings")).toBeTruthy();

    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) => {
      if (!record) {
        return null;
      }

      if (record.id === "completed-owed") {
        return {
          ok: true,
          data: {
            currency: "USD",
            totalCents: 8400,
            itemBreakdown: [],
            people: [
              {
                participantId: "ana",
                name: "Ana",
                isPayer: true,
                paidCents: 8400,
                consumedCents: 0,
                netCents: 8400,
              },
              {
                participantId: "bruno",
                name: "Bruno",
                isPayer: false,
                paidCents: 0,
                consumedCents: 4200,
                netCents: -4200,
              },
              {
                participantId: "zoe",
                name: "Zoe",
                isPayer: false,
                paidCents: 0,
                consumedCents: 4200,
                netCents: -4200,
              },
            ],
            transfers: [],
          },
        };
      }

      if (record.id === "pending-owe") {
        return {
          ok: true,
          data: {
            currency: "USD",
            totalCents: 4550,
            itemBreakdown: [],
            people: [
              {
                participantId: "ana",
                name: "Ana",
                isPayer: true,
                paidCents: 0,
                consumedCents: 4550,
                netCents: -4550,
              },
              {
                participantId: "bruno",
                name: "Bruno",
                isPayer: false,
                paidCents: 4550,
                consumedCents: 0,
                netCents: 4550,
              },
            ],
            transfers: [],
          },
        };
      }

      if (record.id === "draft-no-payer") {
        return {
          ok: true,
          data: {
            currency: "USD",
            totalCents: 0,
            itemBreakdown: [],
            people: [
              {
                participantId: "ana",
                name: "Ana",
                isPayer: false,
                paidCents: 0,
                consumedCents: 0,
                netCents: 0,
              },
            ],
            transfers: [],
          },
        };
      }

      return null;
    });

    mockStoreState.records = [
      buildRecord({
        id: "completed-owed",
        status: "completed",
        values: {
          ...buildRecord().values,
          items: [
            { ...buildRecord().values.items[0], name: "Balthazar Dinner" },
          ],
        },
      }),
      buildRecord({
        id: "pending-owe",
        step: 3,
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          items: [{ ...buildRecord().values.items[0], name: "Whole Foods" }],
        },
      }),
      buildRecord({
        id: "movie-night",
        step: 5,
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], name: "Movie Night" }],
        },
      }),
      buildRecord({
        id: "draft-no-payer",
        step: 4,
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          payerParticipantId: "",
          items: [{ ...buildRecord().values.items[0], name: "No Payer Yet" }],
        },
      }),
      buildRecord({
        id: "draft-no-items",
        step: 4,
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          payerParticipantId: "ana",
          items: [],
        },
      }),
      buildRecord({
        id: "coffee-run",
        step: 5,
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          items: [{ ...buildRecord().values.items[0], name: "Coffee Run" }],
        },
      }),
    ];
    rerender(<HomeScreen />);
    act(() => require("./archiveChanges").notifyArchiveChange({ type: "invalidate" }));
    await act(async () => {});
    await act(async () => {});
    expect(screen.getByText("Split Bill")).toBeTruthy();
    expect(screen.getByText("Recent")).toBeTruthy();
    expect(screen.getByText("View All")).toBeTruthy();
    expect(screen.getAllByText("Settled").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Draft · Items").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Draft · Split").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Draft · Payer").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/84/).length).toBeGreaterThan(0);
    expect(screen.getByTestId("home-balance-owe-title")).toBeTruthy();
  });

  it("hides home balances when the balance feature is disabled", () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      balanceFeatureEnabled: false,
      defaultCurrency: "EUR",
    });

    render(<HomeScreen />);
    expect(screen.queryByTestId("home-balance-owed-title")).toBeNull();
    expect(screen.queryByText("Owe")).toBeNull();
  });

  it("computes home balances for a debtor owner and falls back to zero when the owner is not in a bill", async () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) => {
      if (!record) {
        return null;
      }

      if (record.id === "owner-debtor") {
        return {
          ok: true,
          data: {
            currency: "USD",
            totalCents: 4550,
            itemBreakdown: [],
            people: [
              {
                participantId: "ana",
                name: "Ana",
                isPayer: true,
                paidCents: 4550,
                consumedCents: 0,
                netCents: 4550,
              },
              {
                participantId: "bruno",
                name: "Bruno",
                isPayer: false,
                paidCents: 0,
                consumedCents: 4550,
                netCents: -4550,
              },
            ],
            transfers: [],
          },
        };
      }

      return {
        ok: true,
        data: {
          currency: "USD",
          totalCents: 1200,
          itemBreakdown: [],
          people: [
            {
              participantId: "ana",
              name: "Ana",
              isPayer: true,
              paidCents: 1200,
              consumedCents: 0,
              netCents: 1200,
            },
            {
              participantId: "zoe",
              name: "Zoe",
              isPayer: false,
              paidCents: 0,
              consumedCents: 1200,
              netCents: -1200,
            },
          ],
          transfers: [],
        },
      };
    });

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Bruno",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [buildRecord({ id: "owner-debtor" })];
    const { rerender } = render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getAllByText(/45,50|45.50/).length).toBeGreaterThan(0);
    expect(screen.getByTestId("home-balance-owe-title")).toBeTruthy();

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [buildRecord({ id: "owner-missing" })];
    rerender(<HomeScreen />);
    act(() => require("./archiveChanges").notifyArchiveChange({ type: "invalidate" }));
    await act(async () => {});
    await act(async () => {});
    expect(screen.getByText("Draft · Setup")).toBeTruthy();
    expect(screen.getAllByText(/0,00|0.00/).length).toBeGreaterThan(0);
  });

  it("handles missing settlement state, settled debtors, and zero-net owners on home balances", async () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) => {
      if (!record) {
        return null;
      }

      return {
        ok: true,
        data: {
          currency: "EUR",
          totalCents: 600,
          itemBreakdown: [],
          people: [
            {
              participantId: "ana",
              name: "Ana",
              isPayer: true,
              paidCents: 600,
              consumedCents: 300,
              netCents: 300,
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
              consumedCents: 0,
              netCents: 0,
            },
          ],
          transfers: [],
        },
      };
    });

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Bruno",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [
      buildRecord({
        id: "settled-owner",
        settlementState: {
          settledParticipantIds: ["bruno"],
        },
      }),
    ];
    const { rerender } = render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getByTestId("home-balance-owe-title")).toBeTruthy();
    expect(
      screen.getAllByText(/0,00|€0.00|\$0.00|EUR 0.00/).length,
    ).toBeGreaterThan(0);

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Zoe",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [
      buildRecord({
        id: "zero-net-owner",
        settlementState: undefined,
      }),
    ];
    rerender(<HomeScreen />);
    await act(async () => {});
    expect(
      screen.getAllByText(/0,00|€0.00|\$0.00|EUR 0.00/).length,
    ).toBeGreaterThan(0);
  });

  it("renders combined and user-paid split row displays from the shared setting", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      splitListAmountDisplay: "totalAndRemaining",
    });
    mockStoreState.records = [buildRecord({ status: "completed" })];

    const { rerender } = render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getByText("Total")).toBeTruthy();
    expect(screen.getByText("Owed")).toBeTruthy();
    expect(screen.getByText(/9,00|EUR 9.00|9.00/)).toBeTruthy();
    expect(
      screen.getAllByText(/6,00|€6.00|EUR 6.00|6.00/).length,
    ).toBeGreaterThan(0);

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      splitListAmountDisplay: "userPaid",
    });
    mockStoreState.records = [
      buildRecord({ id: "owner-missing", status: "completed" }),
    ];
    rerender(<HomeScreen />);
    act(() => require("./archiveChanges").notifyArchiveChange({ type: "invalidate" }));
    await act(async () => {});
    await act(async () => {});

    expect(screen.getByText("Consumed")).toBeTruthy();
    expect(
      screen.getAllByText(/0,00|€0.00|EUR 0.00|0.00/).length,
    ).toBeGreaterThan(0);
  });

  it("shows only nothing due on the outstanding side in total + outstanding mode", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      splitListAmountDisplay: "totalAndRemaining",
    });
    mockStoreState.records = [
      buildRecord({ id: "owner-missing", status: "completed" }),
    ];

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));

    expect(await screen.findByText("Total")).toBeTruthy();
    expect(screen.getByText(/9,00|\u20AC9.00|EUR 9.00/)).toBeTruthy();
    const splitRow = screen.getByLabelText("Open split Groceries");
    expect(within(splitRow).getByText("Nothing due")).toBeTruthy();
    expect(within(splitRow).queryByText(/0,00|EUR 0.00/)).toBeNull();
  });

  it("shows outstanding-only nothing due", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      splitListAmountDisplay: "remaining",
    });
    mockStoreState.records = [
      buildRecord({ id: "owner-missing", status: "completed" }),
    ];

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));

    const splitRow = await screen.findByLabelText("Open split Groceries");
    expect(within(splitRow).getByText("Nothing due")).toBeTruthy();
  });

  it("shows consumed share instead of paid amount in you consumed mode", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Bruno",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      splitListAmountDisplay: "userPaid",
    });
    mockStoreState.records = [buildRecord({ status: "completed" })];

    render(<HomeScreen />);
    await act(async () => {});

    expect(screen.getByText("Consumed")).toBeTruthy();
    expect(
      screen.getAllByText(/3,00|€3.00|EUR 3.00|3.00/).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/9,00|€9.00|EUR 9.00/)).toBeNull();
  });

  it("preserves payer debt direction in home balances and recent rows when the payer owes others", async () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) => {
      if (!record) {
        return null;
      }

      return {
        ok: true,
        data: {
          currency: "EUR",
          totalCents: 200,
          itemBreakdown: [],
          people: [
            {
              participantId: "ana",
              name: "Ana",
              isPayer: true,
              paidCents: 200,
              consumedCents: 350,
              netCents: -150,
            },
            {
              participantId: "bruno",
              name: "Bruno",
              isPayer: false,
              paidCents: 0,
              consumedCents: -50,
              netCents: 50,
            },
            {
              participantId: "zoe",
              name: "Zoe",
              isPayer: false,
              paidCents: 0,
              consumedCents: 150,
              netCents: 100,
            },
          ],
          transfers: [],
        },
      };
    });

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [buildRecord({ id: "reverse-payer" })];

    render(<HomeScreen />);
    await act(async () => {});

    expect(screen.getByTestId("home-balance-owe-title")).toBeTruthy();
    expect(screen.getAllByText(/1,50|1.50/).length).toBeGreaterThan(0);
  });

  it("shows the owner as owed when a non-payer creditor is due money from the payer", async () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) => {
      if (!record) {
        return null;
      }

      return {
        ok: true,
        data: {
          currency: "EUR",
          totalCents: 200,
          itemBreakdown: [],
          people: [
            {
              participantId: "ana",
              name: "Ana",
              isPayer: true,
              paidCents: 200,
              consumedCents: 350,
              netCents: -150,
            },
            {
              participantId: "bruno",
              name: "Bruno",
              isPayer: false,
              paidCents: 0,
              consumedCents: -50,
              netCents: 50,
            },
            {
              participantId: "zoe",
              name: "Zoe",
              isPayer: false,
              paidCents: 0,
              consumedCents: 150,
              netCents: 100,
            },
          ],
          transfers: [],
        },
      };
    });

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Bruno",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
    });
    mockStoreState.records = [buildRecord({ id: "reverse-creditor" })];

    render(<HomeScreen />);
    await act(async () => {});

    expect(screen.getByTestId("home-balance-owed-title")).toBeTruthy();
    expect(screen.getAllByText(/0,50|0.50/).length).toBeGreaterThan(0);
  });

  it("scopes home balances to the selected default currency when records mix currencies", async () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) => {
      if (!record) {
        return null;
      }

      if (record.id === "usd-record") {
        return {
          ok: true,
          data: {
            currency: "USD",
            totalCents: 1200,
            itemBreakdown: [],
            people: [
              {
                participantId: "ana",
                name: "Ana",
                isPayer: true,
                paidCents: 1200,
                consumedCents: 0,
                netCents: 1200,
              },
              {
                participantId: "bruno",
                name: "Bruno",
                isPayer: false,
                paidCents: 0,
                consumedCents: 1200,
                netCents: -1200,
              },
            ],
            transfers: [],
          },
        };
      }

      return {
        ok: true,
        data: {
          currency: "EUR",
          totalCents: 300,
          itemBreakdown: [],
          people: [
            {
              participantId: "ana",
              name: "Ana",
              isPayer: true,
              paidCents: 300,
              consumedCents: 0,
              netCents: 300,
            },
            {
              participantId: "bruno",
              name: "Bruno",
              isPayer: false,
              paidCents: 0,
              consumedCents: 300,
              netCents: -300,
            },
          ],
          transfers: [],
        },
      };
    });

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: [],
    });
    mockStoreState.records = [
      buildRecord({
        id: "usd-record",
        values: { ...buildRecord().values, currency: "USD" },
      }),
      buildRecord({ id: "eur-record" }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getAllByText(/3,00|3.00/).length).toBeGreaterThan(0);
    expect(screen.queryByText("$12.00")).toBeNull();
  });

  it("covers denied camera/library permissions and custom currency collision fallbacks", async () => {
    const collisionCodes = [
      "CUR",
      ...Array.from({ length: 999 }, (_, index) => {
        const suffix = String(index + 1);
        return `${"CUR".slice(0, Math.max(0, 3 - suffix.length))}${suffix}`;
      }),
    ];

    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "EUR",
      customCurrencies: collisionCodes.map((code, index) => ({
        code,
        name: `Currency ${index}`,
        symbol: `$${index}`,
      })),
    });
    const createIdSpy = jest.spyOn(domain, "createId").mockReturnValue("!!!");

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");
    fireEvent.changeText(screen.getByPlaceholderText("Currency name"), "Cur");
    fireEvent.changeText(screen.getByPlaceholderText("Currency symbol"), "#");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save"));
    });
    expect(screen.queryByPlaceholderText("Currency name")).toBeNull();
    createIdSpy.mockRestore();
  });

  it("opens completed records, falls back unknown draft routes, and starts a split from the hero card", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "draft-unknown",
        step: 99,
      }),
      buildRecord({
        status: "completed",
        step: 99,
        values: {
          ...buildRecord().values,
          items: [],
        },
      }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    await act(async () => { fireEvent.press(screen.getByText("Groceries")); });
    expect(mockPush).toHaveBeenCalledWith("/split/draft-unknown/overview");

    await act(async () => { fireEvent.press(screen.getByText("Untitled split")); });
    expect(mockPush).toHaveBeenCalledWith("/split/draft-1/overview");

    await act(async () => {
      fireEvent.press(screen.getByText("Start New Split"));
    });
    await waitFor(() => {
      expect(mockStoreState.createDraft).toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith("/split/draft-2/setup");
    });
  });

  it("creates a split only once while the start action is still in progress", async () => {
    let resolveCreateDraft: ((value: any) => void) | null = null;
    const pendingCreateDraft = new Promise((resolve) => {
      resolveCreateDraft = resolve;
    });
    mockStoreState.createDraft = jest.fn(() => pendingCreateDraft as any);

    render(<HomeScreen />);
    const startButton = screen.getByText("Start New Split");

    fireEvent.press(startButton);
    fireEvent.press(startButton);

    expect(mockStoreState.createDraft).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => {
      resolveCreateDraft?.(buildRecord({ id: "draft-2" }));
      await pendingCreateDraft;
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/split/draft-2/setup");
    });
  });

  it("routes completed home records straight to results", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "completed-direct",
        status: "completed",
        values: {
          ...buildRecord().values,
          items: [
            { ...buildRecord().values.items[0], name: "Completed direct" },
          ],
        },
      }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    await act(async () => { fireEvent.press(screen.getByText("Completed direct")); });
    expect(mockPush).toHaveBeenCalledWith("/split/completed-direct/results");
  });

  it("queues draft deletion from home, supports undo, and commits after the delay", async () => {
    jest.useFakeTimers();
    mockStoreState.records = [
      buildRecord({
        id: "draft-delete-me",
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], name: "Delete Me" }],
        },
      }),
      buildRecord({
        id: "draft-delete-next",
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], name: "Delete Next" }],
        },
      }),
    ];

    const view = render(<HomeScreen />);
    await act(async () => {});
    fireEvent(screen.getByLabelText("Open split Delete Me"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete split Delete Me"));
    act(() => jest.advanceTimersByTime(350));
    expect(screen.getByText("Split deleted")).toBeTruthy();
    expect(screen.queryByLabelText("Delete split Delete Me")).toBeNull();
    expect(mockStoreState.removeRecord).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalledWith(
      "/split/draft-delete-me/overview",
    );

    fireEvent.press(screen.getByLabelText("Undo delete"));
    await act(async () => {});
    expect(screen.queryByText("Split deleted")).toBeNull();
    expect(screen.getByLabelText("Open split Delete Me")).toBeTruthy();
    expect(mockStoreState.removeRecord).not.toHaveBeenCalled();

    fireEvent(screen.getByLabelText("Open split Delete Me"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete split Delete Me"));
    act(() => jest.advanceTimersByTime(350));
    await act(async () => {});
    fireEvent(screen.getByLabelText("Open split Delete Next"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete split Delete Next"));
    act(() => jest.advanceTimersByTime(350));
    expect(mockStoreState.removeRecord).toHaveBeenCalledWith("draft-delete-me");
    expect(screen.queryByLabelText("Delete split Delete Next")).toBeNull();

    view.unmount();
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(mockStoreState.removeRecord).toHaveBeenCalledTimes(2);
    expect(mockStoreState.removeRecord).toHaveBeenCalledWith(
      "draft-delete-next",
    );
    jest.useRealTimers();
  });

  it.each(["timer", "unmount", "replacement"])("ignores a pre-restore deletion on %s", async (path) => {
    jest.useFakeTimers();
    mockStoreState.records = [
      buildRecord({ id: "restored-split", values: { ...buildRecord().values, splitName: "Groceries" } }),
      buildRecord({ id: "second-split", values: { ...buildRecord().values, splitName: "Dinner" } }),
    ];
    const revision = require("./store").getBackupRevision as jest.Mock;
    revision.mockReturnValue(0);
    try {
      const view = render(<HomeScreen />);
      await act(async () => {});
      fireEvent(screen.getByLabelText("Open split Groceries"), "longPress");
      fireEvent.press(screen.getByLabelText("Delete split Groceries"));
      act(() => jest.advanceTimersByTime(350));
      expect(screen.getByText("Split deleted")).toBeTruthy();
      await act(async () => {});
      revision.mockReturnValue(1);
      if (path === "timer") act(() => jest.advanceTimersByTime(4000));
      if (path === "replacement") {
        fireEvent(screen.getByLabelText("Open split Dinner"), "longPress");
        fireEvent.press(screen.getByLabelText("Delete split Dinner"));
        act(() => jest.advanceTimersByTime(350));
        expect(mockStoreState.removeRecord).not.toHaveBeenCalled();
      }
      view.unmount();
      expect(mockStoreState.removeRecord).not.toHaveBeenCalledWith("restored-split");
      if (path === "replacement") expect(mockStoreState.removeRecord).toHaveBeenCalledWith("second-split");
    } finally {
      revision.mockReturnValue(0);
      jest.useRealTimers();
    }
  });

  it("commits a queued home deletion after the undo window expires", async () => {
    jest.useFakeTimers();
    mockStoreState.records = [
      buildRecord({
        id: "draft-expire-delete",
        values: {
          ...buildRecord().values,
          items: [{ ...buildRecord().values.items[0], name: "Expire Delete" }],
        },
      }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    fireEvent(screen.getByLabelText("Open split Expire Delete"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete split Expire Delete"));
    act(() => jest.advanceTimersByTime(350));
    expect(screen.getByText("Split deleted")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(4000);
      await Promise.resolve();
    });

    expect(mockStoreState.removeRecord).toHaveBeenCalledWith(
      "draft-expire-delete",
    );
    expect(screen.queryByText("Split deleted")).toBeNull();
    jest.useRealTimers();
  });

  it("derives the home pending stage from current record validity instead of stale stored step metadata", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "draft-stale-payer",
        step: 2,
        values: {
          ...buildRecord().values,
          participants: [],
          payerParticipantId: "",
        },
      }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getByText("Draft · People")).toBeTruthy();

    await act(async () => { fireEvent.press(screen.getByText("Groceries")); });
    expect(mockPush).toHaveBeenCalledWith(
      "/split/draft-stale-payer/participants",
    );
  });

  it("keeps a valid-but-not-advanced draft on participants from home until the user reaches payer", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "draft-not-advanced",
        step: 1,
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          payerParticipantId: "",
          items: [],
        },
      }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getByText("Draft · Setup")).toBeTruthy();

    await act(async () => { fireEvent.press(screen.getByText("Untitled split")); });
    expect(mockPush).toHaveBeenCalledWith("/split/draft-not-advanced/setup");
  });

  it("falls back to participants from home when a draft stores a non-finite step value", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "draft-nan-step",
        step: Number.NaN,
        values: {
          ...buildRecord().values,
          participants: [
            { id: "ana", name: "Ana" },
            { id: "bruno", name: "Bruno" },
          ],
          payerParticipantId: "",
          items: [],
        },
      }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getByText("Draft · Setup")).toBeTruthy();
  });

  it("opens the splits tab from view all, filters records, and loads more rows on demand", async () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) => {
      if (!record) {
        return null;
      }

      if (record.id === "split-3" || record.id === "split-8") {
        return {
          ok: true,
          data: {
            currency: "EUR",
            totalCents: 900,
            itemBreakdown: [],
            people: [
              {
                participantId: "ana",
                name: "Ana",
                isPayer: true,
                paidCents: 300,
                consumedCents: 300,
                netCents: 0,
              },
              {
                participantId: "bruno",
                name: "Bruno",
                isPayer: false,
                paidCents: 600,
                consumedCents: 600,
                netCents: 0,
              },
            ],
            transfers: [],
          },
        };
      }

      return {
        ok: true,
        data: {
          currency: "EUR",
          totalCents: 900,
          itemBreakdown: [],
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
      };
    });

    const splitRecords = Array.from({ length: 22 }, (_, index) =>
      buildRecord({
        id: `split-${index + 1}`,
        status: index % 2 === 0 ? "completed" : "draft",
        createdAt: `2026-04-${String(22 - index).padStart(2, "0")}T10:00:00.000Z`,
        updatedAt: `2026-04-${String(22 - index).padStart(2, "0")}T10:00:00.000Z`,
        values: {
          ...buildRecord().values,
          items: [
            { ...buildRecord().values.items[0], name: `Split ${index + 1}` },
          ],
        },
      }),
    );
    mockStoreState.records = splitRecords;

    const view = render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));
    expect(screen.getAllByText("Splits").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Show filters")).toBeTruthy();
    expect(screen.queryByText("Filters")).toBeNull();
    expect(await screen.findByText("Split 1")).toBeTruthy();
    await waitFor(() => expect(require("../../storage/splitList").listSplitSummaries).toHaveBeenCalledWith(expect.objectContaining({ limit: 15, order: "newest", cursor: expect.objectContaining({ id: "split-5" }) })));
    expect(view.UNSAFE_getByType(FlatList).props.data.map((record: any) => record.id)).not.toContain("split-21");

    let list = view.UNSAFE_root.find(
      (node: any) => typeof node.props.onScroll === "function",
    );
    act(() => {
      list.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 100 },
          layoutMeasurement: { height: 800 },
          contentSize: { height: 1900 },
        },
      });
    });
    expect(view.UNSAFE_getByType(FlatList).props.data.map((record: any) => record.id)).not.toContain("split-21");
    act(() => {
      list.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 1000 },
          layoutMeasurement: { height: 800 },
          contentSize: { height: 1900 },
        },
      });
    });
    await waitFor(() => expect(view.UNSAFE_getByType(FlatList).props.data.map((record: any) => record.id)).toContain("split-21"));
    act(() => {
      list.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 1100 },
          layoutMeasurement: { height: 800 },
          contentSize: { height: 1900 },
        },
      });
    });
    list = view.UNSAFE_root.find(
      (node: any) => typeof node.props.onScroll === "function",
    );
    expect(list).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Show filters"));
    expect(screen.getByText("Filters")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Settled"));
    expect(await screen.findByText("Split 1")).toBeTruthy();
    expect(require("../../storage/splitList").listSplitSummaries).toHaveBeenLastCalledWith(expect.objectContaining({ status: "settled", limit: 20 }));
    expect(screen.queryByText("Split 2")).toBeNull();

    fireEvent.press(screen.getByLabelText("Unsettled"));
    expect(await screen.findByText("Split 2")).toBeTruthy();
    expect(screen.queryByText("Split 1")).toBeNull();

    fireEvent.press(screen.getAllByLabelText("All")[0]);
    fireEvent.press(screen.getByLabelText("Nothing due"));
    expect(await screen.findByText("Split 3")).toBeTruthy();
    expect(require("../../storage/splitList").listSplitSummaries).toHaveBeenLastCalledWith(expect.objectContaining({ eligibleIds: ["split-3", "split-8"] }));
    expect(screen.getByText("Split 8")).toBeTruthy();
    expect(screen.queryByText("Split 1")).toBeNull();

    fireEvent.press(screen.getByLabelText("Something due"));
    expect(await screen.findByText("Split 1")).toBeTruthy();
    expect(screen.getByText("Split 2")).toBeTruthy();
    expect(screen.queryByText("Split 3")).toBeNull();

    fireEvent.press(screen.getByLabelText("Oldest"));
    expect(await screen.findByText("Split 22")).toBeTruthy();
  });

  it("shows the empty state on the splits tab when no records match", async () => {
    mockStoreState.records = [];
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));
    expect(await screen.findByText("No splits here")).toBeTruthy();
  });

  it("shows the empty state when a balance filter matches no archived splits", async () => {
    const unpaid = buildRecord({ id: "unpaid-only", status: "completed", values: { ...buildRecord().values, splitName: "Unpaid only" } });
    mockArchivedRecords = [unpaid];
    mockStoreState.records = [];
    const { getHomeBalanceEntry } = require("./screens/shared/settlementUtils");
    require("./screens/home/scanHomeBalances").scanHomeBalances.mockResolvedValueOnce([getHomeBalanceEntry(unpaid, "Ana", "EUR", require("./store").getSettlementPreview)]);
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));
    await screen.findByLabelText("Open split Unpaid only");
    fireEvent.press(screen.getByLabelText("Show filters"));
    fireEvent.press(screen.getByLabelText("Nothing due"));
    expect(await screen.findByText("No splits here")).toBeTruthy();
  });

  it("requests five recent rows for Home in newest order", async () => {
    mockStoreState.records = Array.from({ length: 7 }, (_, index) => buildRecord({
      id: `recent-${index}`,
      createdAt: `2026-04-${String(20 - index).padStart(2, "0")}T10:00:00.000Z`,
      values: { ...buildRecord().values, splitName: `Recent ${index}` },
    }));
    render(<HomeScreen />);
    expect(await screen.findByLabelText("Open split Recent 0")).toBeTruthy();
    expect(screen.getByLabelText("Open split Recent 4")).toBeTruthy();
    expect(require("../../storage/splitList").listSplitSummaries).toHaveBeenCalledWith(expect.objectContaining({ order: "newest", limit: 5 }));
  });

  it("loads an older split for its row and opens that split by ID", async () => {
    const old = buildRecord({ id: "older", values: { ...buildRecord().values, splitName: "Older dinner" } });
    mockArchivedRecords = [old];
    mockStoreState.records = [];
    mockStoreState.openRecord.mockResolvedValueOnce(old);
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));
    fireEvent.press(await screen.findByLabelText("Open split Older dinner"));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringContaining("/split/older/")));
    expect(mockStoreState.openRecord).toHaveBeenCalledWith("older", expect.any(Function));
  });

  it("keeps older pages visible while an action hydrates and releases a split", async () => {
    mockArchivedRecords = Array.from({ length: 22 }, (_, index) => buildRecord({
      id: `archived-${index}`,
      createdAt: `2026-04-${String(22 - index).padStart(2, "0")}T10:00:00.000Z`,
      values: { ...buildRecord().values, splitName: `Archived ${index}` },
    }));
    mockStoreState.records = [];
    const old = mockArchivedRecords[20];
    mockStoreState.loadRecord.mockResolvedValue(old);
    const view = render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));
    await screen.findByLabelText("Open split Archived 0");
    await waitFor(() => expect(view.UNSAFE_getByType(FlatList).props.data.map((row: any) => row.id)).toContain("archived-19"));
    const list = view.UNSAFE_getByType(FlatList);
    act(() => list.props.onScroll({ nativeEvent: { contentOffset: { y: 1000 }, layoutMeasurement: { height: 800 }, contentSize: { height: 1900 } } }));
    await waitFor(() => expect(view.UNSAFE_getByType(FlatList).props.data.map((row: any) => row.id)).toContain(old.id));
    mockStoreState.records = [old];
    view.rerender(<HomeScreen />);
    expect(view.UNSAFE_getByType(FlatList).props.data.map((row: any) => row.id)).toContain(old.id);
    mockStoreState.records = [];
    view.rerender(<HomeScreen />);
    expect(view.UNSAFE_getByType(FlatList).props.data.map((row: any) => row.id)).toContain(old.id);
  });

  it("shows balances and filters from older splits that are not loaded", async () => {
    const unpaid = buildRecord({ id: "unpaid", status: "completed", values: { ...buildRecord().values, splitName: "Unpaid" } });
    const paid = buildRecord({ id: "paid", status: "completed", values: { ...buildRecord().values, splitName: "Paid" }, settlementState: { settledParticipantIds: ["bruno", "zoe"] } });
    mockArchivedRecords = [unpaid, paid];
    mockStoreState.records = [];
    const { getHomeBalanceEntry } = require("./screens/shared/settlementUtils");
    const resolve = require("./store").getSettlementPreview;
    require("./screens/home/scanHomeBalances").scanHomeBalances.mockResolvedValueOnce([getHomeBalanceEntry(unpaid, "Ana", "EUR", resolve), getHomeBalanceEntry(paid, "Ana", "EUR", resolve)]);
    render(<HomeScreen />);
    await waitFor(() => expect(screen.getByTestId("home-balance-owed-amount").props.children).toMatch(/6,00|€6.00|EUR 6.00/));
    fireEvent.press(screen.getByLabelText("View all splits"));
    await screen.findByLabelText("Open split Paid");
    fireEvent.press(screen.getByLabelText("Show filters"));
    fireEvent.press(screen.getByLabelText("Nothing due"));
    expect(await screen.findByLabelText("Open split Paid")).toBeTruthy();
    expect(require("../../storage/splitList").listSplitSummaries).toHaveBeenLastCalledWith(expect.objectContaining({ eligibleIds: ["paid"] }));
  });

  it("reports a failed balance scan and retries it", async () => {
    require("./screens/home/scanHomeBalances").scanHomeBalances.mockRejectedValueOnce(new Error("read failed")).mockResolvedValueOnce([]);
    render(<HomeScreen />);
    expect(await screen.findByText(/Could not calculate balances/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Try again"));
    await waitFor(() => expect(require("./screens/home/scanHomeBalances").scanHomeBalances).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("home-balance-owed-amount")).toBeTruthy();
  });

  it("keeps a later-page retry on Splits while Home displays its cached rows", async () => {
    mockStoreState.records = Array.from({ length: 6 }, (_, index) => buildRecord({ id: `retry-${index}` }));
    render(<HomeScreen />);
    await screen.findAllByLabelText("Open split Groceries");
    require("../../storage/splitList").listSplitSummaries.mockRejectedValueOnce(new Error("read failed"));
    fireEvent.press(screen.getByLabelText("View all splits"));
    expect(await screen.findByText(/Could not load splits/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Open Home"));
    expect(screen.getAllByLabelText("Open split Groceries")).toHaveLength(5);
    expect(screen.queryByLabelText("Try again")).toBeNull();
    fireEvent.press(screen.getByLabelText("Open Splits"));
    fireEvent.press(screen.getByLabelText("Try again"));
    await waitFor(() => expect(require("../../storage/splitList").listSplitSummaries).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByText(/Could not load splits/)).toBeNull());
  });

  it("offers retry on Home when the shared first page fails", async () => {
    require("../../storage/splitList").listSplitSummaries.mockRejectedValueOnce(new Error("read failed"));
    render(<HomeScreen />);
    expect(await screen.findByText(/Could not load splits/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByLabelText("Open split Groceries")).toBeTruthy();
  });

  it("excludes a pending deletion from paged results and restores it on Undo", async () => {
    const record = buildRecord({ id: "delete-paged", values: { ...buildRecord().values, splitName: "Paged dinner" } });
    mockStoreState.records = [record];
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));
    fireEvent(await screen.findByLabelText("Open split Paged dinner"), "longPress");
    fireEvent.press(screen.getByLabelText("Delete split Paged dinner"));
    await screen.findByLabelText("Undo delete");
    await waitFor(() => expect(require("../../storage/splitList").listSplitSummaries).toHaveBeenLastCalledWith(expect.objectContaining({ excludedId: "delete-paged" })));
    fireEvent.press(screen.getByLabelText("Undo delete"));
    expect(await screen.findByLabelText("Open split Paged dinner")).toBeTruthy();
    expect(mockStoreState.removeRecord).not.toHaveBeenCalled();
  });

  it("applies tag filters only after confirming the tag picker and supports all or any matching", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "split-restaurant",
        updatedAt: "2026-04-03T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          splitName: "Dinner",
          tagIds: ["tag-restaurant"],
          items: [{ ...buildRecord().values.items[0], name: "Dinner" }],
        },
      }),
      buildRecord({
        id: "split-groceries",
        updatedAt: "2026-04-02T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          splitName: "Market",
          tagIds: ["tag-groceries"],
          items: [{ ...buildRecord().values.items[0], name: "Market" }],
        },
      }),
      buildRecord({
        id: "split-both",
        updatedAt: "2026-04-01T10:00:00.000Z",
        values: {
          ...buildRecord().values,
          splitName: "Dinner supplies",
          tagIds: ["tag-restaurant", "tag-groceries"],
          items: [
            { ...buildRecord().values.items[0], name: "Dinner supplies" },
          ],
        },
      }),
    ];

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("View all splits"));
    await waitFor(() => expect(screen.getByLabelText("Show filters").props.accessibilityState.disabled).toBe(false));
    fireEvent.press(screen.getByLabelText("Show filters"));
    fireEvent.press(screen.getByLabelText("Choose tag filters"));
    fireEvent.press(screen.getByLabelText("Restaurant"));
    fireEvent.press(screen.getByLabelText("Cancel"));

    expect(await screen.findByText("Dinner")).toBeTruthy();
    expect(screen.getByText("Market")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Choose tag filters"));
    fireEvent.press(screen.getByLabelText("Restaurant"));
    fireEvent.press(screen.getByLabelText("Groceries"));
    fireEvent.press(screen.getByLabelText("Apply"));

    expect(screen.getByText("2 tags selected")).toBeTruthy();
    expect(screen.queryByText("Dinner")).toBeNull();
    expect(screen.queryByText("Market")).toBeNull();
    expect(await screen.findByText("Dinner supplies")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Choose tag filters"));
    fireEvent.press(screen.getByLabelText("Any of"));
    fireEvent.press(screen.getByLabelText("Apply"));

    expect(await screen.findByText("Dinner")).toBeTruthy();
    expect(screen.getByText("Market")).toBeTruthy();
    expect(screen.getByText("Dinner supplies")).toBeTruthy();
  });

  it("returns from View all splits to Home on Android back", async () => {
    let backHandler: (() => boolean | null | undefined) | undefined;
    const remove = jest.fn();
    const backSpy = jest.spyOn(BackHandler, "addEventListener").mockImplementation((eventName, handler) => {
      if (eventName === "hardwareBackPress") backHandler = handler;
      return { remove };
    });
    render(<HomeScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByLabelText("View all splits"));
    expect(screen.getByLabelText("Show filters")).toBeTruthy();
    act(() => { expect(backHandler?.()).toBe(true); });
    expect(screen.getByLabelText("View all splits")).toBeTruthy();
    backSpy.mockRestore();
  });

  it("returns from People and Settings and exits only after two Home back presses", async () => {
    let backHandler: (() => boolean | null | undefined) | undefined;
    const backSpy = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_eventName, handler) => {
      backHandler = handler;
      return { remove: jest.fn() };
    });
    const exit = jest.spyOn(BackHandler, "exitApp").mockImplementation(() => {});
    const toast = jest.spyOn(ToastAndroid, "show").mockImplementation(() => {});
    render(<HomeScreen />);
    await act(async () => {});
    for (const label of ["Open People", "Open Settings"]) {
      fireEvent.press(screen.getByLabelText(label));
      act(() => { expect(backHandler?.()).toBe(true); });
      expect(screen.getByLabelText("View all splits")).toBeTruthy();
    }
    act(() => { expect(backHandler?.()).toBe(true); });
    expect(exit).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalled();
    act(() => { expect(backHandler?.()).toBe(true); });
    expect(exit).toHaveBeenCalledTimes(1);
    backSpy.mockRestore();
    exit.mockRestore();
    toast.mockRestore();
  });

  it("opens Tags and returns using Android back, with backup settings available", () => {
    const handlers: Array<() => boolean | null | undefined> = [];
    const backSpy = jest.spyOn(BackHandler, "addEventListener").mockImplementation((eventName, handler) => {
      if (eventName === "hardwareBackPress") handlers.push(handler);
      return { remove: jest.fn() };
    });
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    expect(screen.getByLabelText("Add tag")).toBeTruthy();
    act(() => { expect(handlers[handlers.length - 1]()).toBe(true); });
    expect(screen.getByText("Organization")).toBeTruthy();
    expect(screen.getByLabelText("Backup & restore")).toBeTruthy();
    expect(screen.queryByText("About your data")).toBeNull();
    backSpy.mockRestore();
  });

  it("shows language settings without a tone selector", () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    expect(screen.getByLabelText("Choose app language")).toBeTruthy();
    expect(screen.queryByLabelText("Choose app tone")).toBeNull();
  });

  it("uses the shared app header without a redundant Settings heading", () => {
    render(<HomeScreen />);
    const homeTitleSize = screen.getByText("Split Bill").props.fontSize;
    fireEvent.press(screen.getByLabelText("Open Settings"));
    expect(screen.getByText("Split Bill").props.fontSize).toBe(homeTitleSize);
    expect(within(screen.getByTestId("settings-tab-scroll")).queryByText("Settings")).toBeNull();
  });

  it("shows the configured app version in Info without an available announcement", () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    const settings = within(screen.getByTestId("settings-tab-scroll"));
    expect(settings.getByText("Info")).toBeTruthy();
    expect(settings.getByText("App version")).toBeTruthy();
    expect(settings.getByText(app.expo.version)).toBeTruthy();
    expect(settings.queryByRole("button", { name: "App version" })).toBeNull();
    expect(settings.queryByRole("button", { name: "What’s New" })).toBeNull();
  });

  it("opens pending What's New announcements from Info", async () => {
    render(<WhatsNewProvider><HomeScreen /></WhatsNewProvider>);
    fireEvent.press(await screen.findByText("See Later"));
    fireEvent.press(screen.getByLabelText("Open Settings"));
    const settings = within(screen.getByTestId("settings-tab-scroll"));
    expect(settings.getByText(app.expo.version)).toBeTruthy();
    fireEvent.press(settings.getByRole("button", { name: "What’s New" }));
    expect(screen.getByRole("button", { name: "Close What’s New" })).toBeTruthy();
  });

  it("does not show a settings save button and still hides navigation while the tag editor is open", () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));

    expect(screen.queryByText("Save Settings")).toBeNull();
    expect(screen.getByLabelText("Open Home")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Add tag"));

    expect(screen.getByText("Create New Tag")).toBeTruthy();
    expect(screen.queryByText("Save Settings")).toBeNull();
    expect(screen.queryByLabelText("Open Home")).toBeNull();

    fireEvent.press(screen.getByLabelText("Cancel"));

    expect(screen.queryByText("Create New Tag")).toBeNull();
    expect(screen.queryByText("Save Settings")).toBeNull();
    expect(screen.getByLabelText("Open Home")).toBeTruthy();
  });

  it("creates a custom tag without an icon from settings", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Add tag"));
    fireEvent.press(screen.getByLabelText("No icon"));
    fireEvent.press(screen.getByLabelText("Select clay color"));
    fireEvent.changeText(screen.getByPlaceholderText("Tag name"), "Utilities");

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Create Tag"));
    });

    expect(mockStoreState.addTag).toHaveBeenCalledWith(
      "Utilities",
      null,
      "clay",
    );
  });

  it("shows a specific error when a tag name is missing", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Add tag"));

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Create Tag"));
    });

    expect(screen.getByText("Tag name is missing.")).toBeTruthy();
    expect(mockStoreState.addTag).not.toHaveBeenCalled();
  });

  it("shows a specific error when a tag name already exists", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Add tag"));
    fireEvent.changeText(screen.getByPlaceholderText("Tag name"), "Restaurant");

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Create Tag"));
    });

    expect(
      screen.getByText("A tag with that name already exists."),
    ).toBeTruthy();
    expect(mockStoreState.addTag).not.toHaveBeenCalled();
  });

  it("creates a custom tag with a user-defined icon and color from settings", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Add tag"));
    fireEvent.press(screen.getByLabelText("Add custom icon"));
    fireEvent.press(screen.getByLabelText("Mock system emoji picker"));
    fireEvent.press(screen.getByLabelText("Add custom color"));
    fireEvent.press(screen.getByLabelText("Mock color picker"));
    fireEvent.changeText(screen.getByPlaceholderText("Tag name"), "Fees");

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Create Tag"));
    });

    expect(mockStoreState.addTag).toHaveBeenCalledWith(
      "Fees",
      "custom:💳",
      "#3366cc",
    );
  });

  it("shows how many splits use a tag before deleting it", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "split-with-groceries",
        values: {
          ...buildRecord().values,
          tagIds: ["tag-groceries"],
        },
      }),
      buildRecord({
        id: "split-with-both-tags",
        values: {
          ...buildRecord().values,
          tagIds: ["tag-groceries", "tag-restaurant"],
        },
      }),
      buildRecord({
        id: "split-with-restaurant",
        values: {
          ...buildRecord().values,
          tagIds: ["tag-restaurant"],
        },
      }),
    ];

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Delete tag Groceries"));

    expect(await screen.findByText("Delete tag?")).toBeTruthy();
    expect(
      screen.getByText(
        "This will remove Groceries from Settings and any existing splits that use it. Currently 2 splits use this tag.",
      ),
    ).toBeTruthy();
  });

  it("counts tag use in unloaded history along with the latest loaded edit", async () => {
    const tagged = (id: string) => buildRecord({ id, values: { ...buildRecord().values, tagIds: ["tag-groceries"] } });
    mockArchivedRecords = [tagged("loaded"), tagged("older"), tagged("oldest")];
    mockStoreState.records = [buildRecord({ id: "loaded", values: { ...buildRecord().values, tagIds: [] } })];
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Delete tag Groceries"));
    expect(await screen.findByText(/Currently 2 splits use this tag/)).toBeTruthy();
  });

  it("reports a failed tag usage lookup and permits retry", async () => {
    require("../../storage/splitList").countSplitTagUsage.mockRejectedValueOnce(new Error("read failed"));
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Delete tag Groceries"));
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith("Could not load splits.", "Please try again.", undefined));
    fireEvent.press(screen.getByLabelText("Delete tag Groceries"));
    expect(await screen.findByText("Delete tag?")).toBeTruthy();
  });

  it("keeps tag deletion available after a failed write and retries", async () => {
    mockStoreState.removeTag.mockRejectedValueOnce(new Error("disk full")).mockResolvedValueOnce(undefined);
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Tags"));
    fireEvent.press(screen.getByLabelText("Delete tag Groceries"));
    await screen.findByText("Delete tag?");
    fireEvent.press(screen.getByLabelText("Delete tag"));
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith("Could not save settings", "Please try again.", undefined));
    expect(screen.getByText("Delete tag?")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Delete tag"));
    await waitFor(() => expect(mockStoreState.removeTag).toHaveBeenCalledTimes(2));
  });

  it("auto-saves profile and feature changes from settings", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    expect(screen.getByText("Account")).toBeTruthy();
    expect(screen.getByText("Default currency")).toBeTruthy();
    expect(screen.getByText("Split rows")).toBeTruthy();
    expect(screen.getByText("Outstanding balance")).toBeTruthy();
    expect(screen.getByText("Track balances")).toBeTruthy();

    fireEvent.press(screen.getByLabelText(/Edit your profile$/));
    expect(screen.getByText("Edit person")).toBeTruthy();
    fireEvent.changeText(screen.getByPlaceholderText("e.g. Marcus"), "Alex");
    await act(async () => { fireEvent.press(screen.getByText("Save")); });
    await waitFor(() => expect(mockStoreState.updateOwnerProfile).toHaveBeenCalledWith(
      expect.objectContaining({ ownerName: "Alex" }),
    ));
    fireEvent.press(screen.getByLabelText("Open Settings"));
    await act(async () => {
      fireEvent(screen.getByLabelText("Toggle track balances"), "valueChange", false);
    });
    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          balanceFeatureEnabled: false,
          splitListAmountDisplay: "total",
        }),
      );
    });
  });

  it("disables balance-based split row options and falls back to total when balance helper is off", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Choose split row amount"));
    expect(
      screen.getByLabelText("Outstanding balance").props.accessibilityState
        .disabled,
    ).toBeFalsy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Total + outstanding"));
    });
    await act(async () => {
      fireEvent(screen.getByLabelText("Toggle track balances"), "valueChange", false);
    });

    await waitFor(() => {
      expect(screen.getByText("Total bill")).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText("Choose split row amount"));
    expect(screen.queryByLabelText("Outstanding balance")).toBeNull();
    expect(screen.queryByLabelText("Total + outstanding")).toBeNull();
    expect(screen.getByLabelText("Total bill")).toBeTruthy();
    expect(screen.getByLabelText("Consumed")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Total bill"));
    await act(async () => {
      fireEvent(screen.getByLabelText("Toggle track balances"), "valueChange", true);
    });
    fireEvent.press(screen.getByLabelText("Choose split row amount"));
    expect(screen.getByLabelText("Outstanding balance")).toBeTruthy();
    expect(screen.getByLabelText("Total + outstanding")).toBeTruthy();

    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          balanceFeatureEnabled: false,
          splitListAmountDisplay: "total",
        }),
      );
    });
  });

  it("auto-saves the split row amount display preference", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Choose split row amount"));
    expect(screen.getByText("Choose what split rows show")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Total + outstanding"));

    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          splitListAmountDisplay: "totalAndRemaining",
        }),
      );
    });
  });

  it("keeps the split rows popup interactive without footer save actions", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    expect(screen.queryByText("Save Settings")).toBeNull();

    fireEvent.press(screen.getByLabelText("Choose split row amount"));
    expect(screen.getByText("Choose what split rows show")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss action sheet"));
    expect(screen.queryByText("Choose what split rows show")).toBeNull();

    fireEvent.press(screen.getByLabelText("Choose split row amount"));
    fireEvent.press(screen.getByLabelText("Total bill"));

    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          splitListAmountDisplay: "total",
        }),
      );
    });
  });

  it("shows settings validation popups and auto-saves custom/default currency updates", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      splitListAmountDisplay: "remaining",
      defaultCurrency: "",
      customCurrencies: [{ code: "POI", name: "Points", symbol: "P" }],
    });

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    await act(async () => {
      fireEvent(screen.getByLabelText("Toggle track balances"), "valueChange", false);
    });
    expect(
      screen.getByText("Please choose a default currency first."),
    ).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");
    fireEvent.changeText(
      screen.getByPlaceholderText("Currency name"),
      "Points",
    );
    fireEvent.changeText(screen.getByPlaceholderText("Currency symbol"), "P");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save"));
    });
    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith({
        defaultCurrency: "PO2",
        customCurrencies: [
          { code: "POI", name: "Points", symbol: "P" },
          { code: "PO2", name: "Points", symbol: "P" },
        ],
      });
    });
  });

  it("blocks leaving settings while the default currency is missing", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      splitListAmountDisplay: "remaining",
      defaultCurrency: "",
      customCurrencies: [],
    });

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText("Open Home"));

    expect(screen.queryByText("Save your changes?")).toBeNull();
    expect(
      screen.getByText("Please choose a default currency first."),
    ).toBeTruthy();
    expect(screen.getByText("Account")).toBeTruthy();
  });

  it("opens the owner editor directly from the compact Settings profile row", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText(/Edit your profile$/));
    expect(screen.getByText("Edit person")).toBeTruthy();
    expect(screen.getByPlaceholderText("e.g. Marcus").props.value).toBe("Ana");
    expect(screen.queryByText("People (1)")).toBeNull();
    fireEvent.press(screen.getByText("Cancel"));
    expect(screen.getByText("People (1)")).toBeTruthy();
  });

  it("allows settings to open the profile editor for a placeholder name", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "You",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      splitListAmountDisplay: "remaining",
      defaultCurrency: "EUR",
      customCurrencies: [],
    });
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    expect(screen.getByText("Account")).toBeTruthy();
  });

  it("builds a fallback custom currency code and leaves settings without save prompts", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      ownerProfileImageUri: "file:///existing.png",
      balanceFeatureEnabled: false,
      splitListAmountDisplay: "remaining",
      defaultCurrency: "EUR",
      customCurrencies: undefined,
    });

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    expect(screen.getByLabelText("Toggle track balances").props.value).toBe(false);
    expect(screen.queryByTestId("home-balance-owed-title")).toBeNull();
    await act(async () => {
      fireEvent(screen.getByLabelText("Toggle track balances"), "valueChange", true);
    });
    fireEvent.press(screen.getByLabelText("Open Splits"));
    expect(screen.queryByText("Save your changes?")).toBeNull();
    fireEvent.press(screen.getByLabelText("Open Settings"));

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");
    fireEvent.changeText(screen.getByPlaceholderText("Currency name"), "123");
    fireEvent.changeText(screen.getByPlaceholderText("Currency symbol"), "#");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save"));
    });
    await act(async () => {
      fireEvent(screen.getByLabelText("Toggle track balances"), "valueChange", true);
    });
    fireEvent.press(screen.getByLabelText("Open Home"));
    expect(screen.queryByText("Save your changes?")).toBeNull();
    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith({
        defaultCurrency: "CUR",
        customCurrencies: [{ code: "CUR", name: "123", symbol: "#" }],
      });
    });
  });

  it("lets settings choose preset currencies and Cancel creation", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Tiago",
      ownerProfileImageUri: "file:///existing.png",
      balanceFeatureEnabled: true,
      splitListAmountDisplay: "remaining",
      defaultCurrency: "EUR",
      customCurrencies: [],
    });

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));

    fireEvent.press(screen.getByLabelText("Choose default currency"));
    fireEvent.press(screen.getByText("US Dollar ($)"));
    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith({
        defaultCurrency: "USD",
      });
    });

    fireEvent.press(screen.getByLabelText("Choose default currency"));
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");
    fireEvent.press(screen.getByLabelText("Cancel"));
    expect(screen.queryByPlaceholderText("Currency name")).toBeNull();
  });

  it("leaves settings without prompting and shows the custom-currency validation popup", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save"));
    });
    expect(screen.getByText("Please add a currency name first.")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));

    fireEvent.press(screen.getByLabelText("Open Home"));
    expect(screen.queryByText("Save your changes?")).toBeNull();
  });

  it("moves through custom currency inputs and clears validation highlights once the user fixes them", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");

    const nameInput = screen.getByPlaceholderText("Currency name");
    const symbolInput = screen.getByPlaceholderText("Currency symbol");

    fireEvent(nameInput, "submitEditing");
    fireEvent.changeText(nameInput, "");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save"));
    });
    expect(screen.getByText("Please add a currency name first.")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));

    fireEvent.changeText(nameInput, "Tokens");
    fireEvent(symbolInput, "submitEditing");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save"));
    });
    expect(screen.getByText("Please add a currency symbol too.")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss split notice"));

    fireEvent.changeText(symbolInput, "T");
    await act(async () => {
      fireEvent(symbolInput, "submitEditing");
    });
    expect(screen.queryByPlaceholderText("Currency name")).toBeNull();
  });

  it("caps the custom currency symbol at 3 characters", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");

    fireEvent.changeText(screen.getByPlaceholderText("Currency name"), "Token");
    fireEvent.changeText(
      screen.getByPlaceholderText("Currency symbol"),
      "ABCD",
    );

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save"));
    });

    expect(screen.queryByPlaceholderText("Currency name")).toBeNull();

    await waitFor(() => {
      expect(mockStoreState.updateSettings).toHaveBeenCalledWith({
        defaultCurrency: "TOK",
        customCurrencies: [{ code: "TOK", name: "Token", symbol: "ABC" }],
      });
    });
  });

  it("opens and cancels the profile editor from Settings", () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    fireEvent.press(screen.getByLabelText(/Edit your profile$/));
    expect(screen.getByText("Edit person")).toBeTruthy();
    fireEvent.press(screen.getByText("Cancel"));
    expect(screen.getByText("People (1)")).toBeTruthy();
  });

  it("dismisses the custom currency modal when tapping outside", async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");

    expect(screen.getByPlaceholderText("Currency name")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Dismiss action sheet"));
    expect(screen.queryByPlaceholderText("Currency name")).toBeNull();
  });

  it("dismisses the custom currency modal with hardware back", async () => {
    const hardwareBackHandlers: Array<() => boolean> = [];
    const removeSubscription = jest.fn();
    jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((eventName: any, handler: any) => {
        if (eventName === "hardwareBackPress") {
          hardwareBackHandlers.push(handler);
        }
        return { remove: removeSubscription } as any;
      });

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });
    fireEvent.press(screen.getByLabelText("Choose other currency"));
    await screen.findByPlaceholderText("Currency name");

    expect(screen.getByPlaceholderText("Currency name")).toBeTruthy();
    expect(hardwareBackHandlers.length).toBeGreaterThan(0);

    act(() => {
      const consumed =
        hardwareBackHandlers[hardwareBackHandlers.length - 1]?.();
      expect(consumed).toBe(true);
    });

    expect(screen.queryByPlaceholderText("Currency name")).toBeNull();
    await waitFor(() => {
      expect(removeSubscription).toHaveBeenCalled();
    });
  });

  it("dismisses the currency action sheet with hardware back", async () => {
    const hardwareBackHandlers: Array<() => boolean> = [];
    const removeSubscription = jest.fn();
    jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((eventName: any, handler: any) => {
        if (eventName === "hardwareBackPress") {
          hardwareBackHandlers.push(handler);
        }
        return { remove: removeSubscription } as any;
      });

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Choose default currency"));
    });

    expect(screen.getByLabelText("Dismiss action sheet")).toBeTruthy();
    expect(hardwareBackHandlers.length).toBeGreaterThan(0);

    act(() => {
      const consumed =
        hardwareBackHandlers[hardwareBackHandlers.length - 1]?.();
      expect(consumed).toBe(true);
    });

    expect(screen.queryByLabelText("Dismiss action sheet")).toBeNull();
    await waitFor(() => {
      expect(removeSubscription).toHaveBeenCalled();
    });
  });

  it("renders fallback settings when profile name is blank", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: undefined,
      ownerProfileImageUri: undefined,
      balanceFeatureEnabled: true,
      defaultCurrency: undefined,
      customCurrencies: undefined,
    });

    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText("Open Settings"));
    expect(screen.getByText("Account")).toBeTruthy();
  });

  it("formats custom-currency home balances through the fallback symbol path", async () => {
    const store = require("./store");
    store.getSettlementPreview.mockImplementation((record: any) =>
      record
        ? {
            ok: true,
            data: {
              currency: "PTS",
              totalCents: 1234,
              itemBreakdown: [],
              people: [
                {
                  participantId: "ana",
                  name: "Ana",
                  isPayer: true,
                  paidCents: 1234,
                  consumedCents: 0,
                  netCents: 1234,
                },
              ],
              transfers: [],
            },
          }
        : null,
    );
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "PTS",
      customCurrencies: [{ code: "PTS", name: "Points", symbol: "P" }],
    });
    mockStoreState.records = [
      buildRecord({ values: { ...buildRecord().values, currency: "PTS" } }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getAllByText("P0.00").length).toBeGreaterThan(0);
  });

  it("uses the chosen default currency for empty home balances", async () => {
    setStoreSettingsFixture(mockStoreState, {
      ownerName: "Ana",
      ownerProfileImageUri: "",
      balanceFeatureEnabled: true,
      defaultCurrency: "PTS",
      customCurrencies: [{ code: "PTS", name: "Points", symbol: "P" }],
    });
    mockStoreState.records = [];

    render(<HomeScreen />);
    await act(async () => {});
    expect(screen.getAllByText("P0.00").length).toBeGreaterThan(0);
  });

  it("falls back to a code label when home money formatting throws", async () => {
    const originalNumberFormat = Intl.NumberFormat;
    try {
      // @ts-expect-error test override
      Intl.NumberFormat = jest.fn(() => {
        throw new Error("boom");
      });

      setStoreSettingsFixture(mockStoreState, {
        ownerName: "Ana",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        customCurrencies: [],
      });
      mockStoreState.records = [buildRecord()];

      render(<HomeScreen />);
    await act(async () => {});
      expect(screen.getAllByText("EUR 6.00").length).toBeGreaterThan(0);
      expect(screen.getAllByText("EUR 0.00").length).toBeGreaterThan(0);
    } finally {
      Intl.NumberFormat = originalNumberFormat;
    }
  });

  it("opens split reminder actions on long press and saves a reminder", async () => {
    render(<HomeScreen />);
    await act(async () => {});

    fireEvent(screen.getByLabelText("Open split Groceries"), "onLongPress");
    expect(screen.getByText("Set reminder")).toBeTruthy();
    mockStoreState.releaseInactiveRecords.mockClear();
    fireEvent.press(screen.getByText("Set reminder"));
    expect(mockStoreState.releaseInactiveRecords).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 360)); });
    expect(screen.queryByLabelText("Next: choose time")).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Set"));
    });

    expect(mockStoreState.setSplitReminder).toHaveBeenCalledWith(
      "draft-1",
      expect.any(String),
    );
  });

  it("deletes a split reminder immediately and restores it with undo", async () => {
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    mockStoreState.clearSplitReminder = jest.fn(async (recordId) => {
      mockStoreState.records = mockStoreState.records.map((record: any) =>
        record.id === recordId
          ? {
              ...record,
              reminderState: { participantDebtReminders: {} },
            }
          : record,
      );
      return undefined;
    });
    mockStoreState.records = [
      buildRecord({
        reminderState: {
          splitReminder: {
            scheduledForIso: futureIso,
            notificationId: "split-reminder",
            createdAt: futureIso,
            updatedAt: futureIso,
          },
          participantDebtReminders: {},
        },
      }),
    ];

    render(<HomeScreen />);
    await act(async () => {});
    fireEvent(screen.getByLabelText("Open split Groceries"), "onLongPress");
    fireEvent.press(screen.getByText("Edit reminder"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 360)); });
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Remove"));
    });

    expect(mockStoreState.clearSplitReminder).toHaveBeenCalledWith("draft-1");
    expect(screen.getByText("Reminder deleted.")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Undo"));
    });
    expect(mockStoreState.setSplitReminder).toHaveBeenCalledWith("draft-1", futureIso);
  });

  it("quick edits split details from row actions without navigating through setup", async () => {
    mockStoreState.records = [
      buildRecord({
        id: "quick-edit-record",
        values: {
          ...buildRecord().values,
          splitName: "Old Dinner",
          currency: "USD",
          tagIds: ["tag-groceries"],
          items: [{ ...buildRecord().values.items[0], name: "Old Dinner" }],
        },
      }),
    ];
    mockStoreState.updateRecordDetails = jest.fn(async (recordId, details) => {
      mockStoreState.records = mockStoreState.records.map((record: any) =>
        record.id === recordId
          ? {
              ...record,
              values: {
                ...record.values,
                splitName: details.splitName,
                tagIds: details.tagIds,
              },
            }
          : record,
      );
    });

    render(<HomeScreen />);
    await act(async () => {});

    fireEvent(screen.getByLabelText("Open split Old Dinner"), "onLongPress");
    expect(screen.getByText("Edit details")).toBeTruthy();
    mockStoreState.releaseInactiveRecords.mockClear();
    fireEvent.press(screen.getByText("Edit details"));
    expect(mockStoreState.releaseInactiveRecords).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 360)); });

    expect(screen.getByText("Edit split details")).toBeTruthy();
    expect(screen.queryByText("Currency")).toBeNull();

    const nameInput = screen.getByDisplayValue("Old Dinner");
    fireEvent.changeText(nameInput, "");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save details"));
    });
    expect(screen.getByText("Split name is missing.")).toBeTruthy();
    expect(mockStoreState.updateRecordDetails).not.toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText("Cancel"));
    expect(screen.queryByText("Edit split details")).toBeNull();
    fireEvent(screen.getByLabelText("Open split Old Dinner"), "onLongPress");
    fireEvent.press(screen.getByText("Edit details"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 360)); });

    const reopenedNameInput = screen.getByDisplayValue("Old Dinner");
    fireEvent.changeText(reopenedNameInput, "Portugal Trip");
    fireEvent.press(screen.getByText("Restaurant"));
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Save details"));
    });

    expect(mockStoreState.updateRecordDetails).toHaveBeenCalledWith(
      "quick-edit-record",
      {
        splitName: "Portugal Trip",
        tagIds: ["tag-groceries", "tag-restaurant"],
        splitDate: "2026-04-04",
        invoicePhotoUri: null,
        invoicePhotoName: null,
        invoicePhotoSize: null,
      },
    );
    expect(mockPush).not.toHaveBeenCalledWith(
      "/split/quick-edit-record/participants",
    );
  });

  it("does not render expired split reminder labels on rows", () => {
    mockStoreState.records = [
      buildRecord({
        reminderState: {
          splitReminder: {
            scheduledForIso: "2020-01-01T09:00:00.000Z",
            notificationId: "old-reminder",
            createdAt: "2020-01-01T08:00:00.000Z",
            updatedAt: "2020-01-01T08:00:00.000Z",
          },
          participantDebtReminders: {},
        },
      }),
    ];

    render(<HomeScreen />);
    expect(screen.queryByText(/Reminder:/i)).toBeNull();
  });

  it("offers edit reminder when a split already has one scheduled", async () => {
    mockStoreState.records = [buildRecord({
      id: "reminded-split",
      reminderState: {
        splitReminder: {
          scheduledForIso: "2030-01-01T09:00:00.000Z",
          notificationId: "existing-reminder",
          createdAt: "2026-04-04T08:00:00.000Z",
          updatedAt: "2026-04-04T08:00:00.000Z",
        },
        participantDebtReminders: {},
      },
    })];

    render(<HomeScreen />);
    await act(async () => {});
    fireEvent(screen.getByLabelText("Open split Groceries"), "longPress");
    fireEvent.press(screen.getByText("Edit reminder"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 360)); });
    expect(screen.getAllByText("Edit reminder").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Update")).toBeTruthy();
  });

  it("keeps split dates out of home split cards", async () => {
    const record = buildRecordFixture({
      id: "dated-home-card",
      values: {
        ...buildRecordFixture().values,
        splitName: "Dated dinner",
        splitDate: "2026-04-04",
      },
    });
    mockStoreState.records = [record];

    render(<HomeScreen />);
    await act(async () => {});

    expect(screen.getByText("Dated dinner")).toBeTruthy();
    expect(screen.queryByText("2026-04-04")).toBeNull();
  });
});
