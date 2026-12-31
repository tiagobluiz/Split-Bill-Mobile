import type { OwnerProfilePatch } from "../../storage/records";
import { selectSplitSettings, type SplitSettingsView } from "./splitSettingsView";

function settingsFixture(view: Partial<SplitSettingsView>) {
  const { ownerName, ownerProfileImageUri, ownerPersonId, profileSetupCompleted,
    people = [], participantGroups = [], ...settings } = view;
  const ownerId = ownerPersonId ?? (ownerName && ownerName !== "You" ? "fixture-owner" : undefined);
  const owner = ownerId && !people.some((person) => person.id === ownerId)
    ? [{ id: ownerId, name: ownerName ?? "You", photoUri: ownerProfileImageUri, createdAt: "now", updatedAt: "now" }]
    : [];
  return {
    settings: { language: "en", balanceFeatureEnabled: true, defaultCurrency: "EUR",
      splitListAmountDisplay: "remaining", customCurrencies: [], ...settings } as import("../../storage/settings").AppSettings,
    people: [...people, ...owner],
    participantGroups,
    ownerPersonId: ownerId,
    profileSetupCompleted: profileSetupCompleted ?? false,
  };
}

type LoadedStore = {
  restoredReminders: jest.Mock;
  membershipMocks: { listRecordIdsForPerson: jest.Mock; listLegacyRecordIdsForPerson: jest.Mock; listPersonNameConflicts: jest.Mock };
  storeModule: typeof import("./store");
  storageMocks: {
    initializeRecordsStorage: jest.Mock;
    listRecords: jest.Mock;
    getRecordById: jest.Mock;
    saveRecord: jest.Mock;
    removeSplitTagAndUpdateSettings: jest.Mock;
    deleteRecord: jest.Mock;
    initializeSettingsStorage: jest.Mock;
    getAppSettings: jest.Mock;
    saveAppSettings: jest.Mock;
    saveOwnerProfileAndLinkedRecords: jest.Mock;
    savePersonAndLinkedRecords: jest.Mock;
    saveParticipantGroup: jest.Mock;
  };
  domainMocks: {
    buildClipboardSummary: jest.Mock;
    buildPdfExportData: jest.Mock;
    computeSettlement: jest.Mock;
    createId: jest.Mock;
    parsePastedItems: jest.Mock;
    rebalancePercentAllocations: jest.Mock;
  };
  reminderMocks: {
    ensureReminderPermission: jest.Mock;
    scheduleReminder: jest.Mock;
    cancelReminder: jest.Mock;
    cancelReminderState: jest.Mock;
    reconcileScheduledReminders: jest.Mock;
  };
  telemetryMocks: {
    trackCustomTagCreated: jest.Mock;
    trackDefaultTagRemoved: jest.Mock;
    trackSplitFlowCompleted: jest.Mock;
  };
};

function createValues() {
  return {
    splitName: "",
    currency: "EUR",
    payerParticipantId: "ana",
    participants: [
      { id: "ana", name: "Ana" },
      { id: "bruno", name: "Bruno" },
    ],
    items: [
      {
        id: "item-even",
        name: "Milk",
        price: "3.50",
        splitMode: "even" as const,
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
      {
        id: "item-shares",
        name: "Bread",
        price: "2.50",
        splitMode: "shares" as const,
        allocations: [
          {
            participantId: "ana",
            evenIncluded: true,
            shares: "2",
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
      {
        id: "item-percent",
        name: "Juice",
        price: "4.00",
        splitMode: "percent" as const,
        allocations: [
          {
            participantId: "ana",
            evenIncluded: true,
            shares: "1",
            percent: "60",
            percentLocked: false,
          },
          {
            participantId: "bruno",
            evenIncluded: true,
            shares: "1",
            percent: "40",
            percentLocked: false,
          },
        ],
      },
    ],
  };
}

function createRecord(overrides: Partial<any> = {}) {
  return {
    id: "draft-1",
    status: "draft" as const,
    step: 1,
    values: createValues(),
    settlementState: {
      settledParticipantIds: [],
    },
    reminderState: {
      participantDebtReminders: {},
    },
    createdAt: "2026-04-04T10:00:00.000Z",
    updatedAt: "2026-04-04T10:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
}

async function loadStore(options?: {
  settings?: any;
  listRecords?: any[];
  recordById?: any | null;
  parseResult?: {
    items: Array<{ name: string; price: string }>;
    warnings: Array<{ code: string; message: string }>;
  };
  rebalanceResult?: any[] | null;
}): Promise<LoadedStore> {
  jest.resetModules();

  const fixture = settingsFixture(options?.settings ?? { ownerName: "You", ownerPersonId: "fixture-owner" });
  const saveOwnerProfile = jest.fn(async (_patch: OwnerProfilePatch) => undefined as void);
  const storageMocks = {
    initializeRecordsStorage: jest.fn(async () => undefined),
    listRecords: jest.fn(async () => options?.listRecords ?? []),
    listReminderRecordCandidates: jest.fn(async () => ({ records: [], nextCursor: null })),
    reconcileReminderCandidate: jest.fn(async () => ({ status: "unchanged" })),
    getRecordById: jest.fn(async (id: string) =>
      options?.recordById && options.recordById.id === id
        ? options.recordById
        : options?.listRecords?.find((record) => record.id === id) ?? null,
    ),
    saveRecord: jest.fn(async (_record?: any) => undefined),
    removeSplitTagAndUpdateSettings: jest.fn(async () => undefined),
    deleteRecord: jest.fn(async (id: string) =>
      options?.recordById?.id === id
        ? options.recordById
        : options?.listRecords?.find((record) => record.id === id) ?? null,
    ),
    initializeSettingsStorage: jest.fn(async () => undefined),
    getAppSettings: jest.fn(async () => fixture.settings),
    saveAppSettings: jest.fn(async (_settings?: any) => undefined),
    saveOwnerProfileAndLinkedRecords: saveOwnerProfile,
    persistOwnerProfile: async (patch: OwnerProfilePatch) => {
      await saveOwnerProfile(patch);
      const state = storeModule!.useSplitStore.getState();
      const current = state.people.find((person) => person.id === state.ownerPersonId);
      const owner = {
        id: state.ownerPersonId ?? "fixture-owner", createdAt: "now", updatedAt: "now",
        ...current, name: patch.ownerName ?? current?.name ?? "You",
        photoUri: patch.ownerProfileImageUri ?? current?.photoUri,
      };
      return { owner, groups: [], profileSetupCompleted: state.profileSetupCompleted || Boolean(patch.profileSetupCompleted) };
    },
    savePersonAndLinkedRecords: jest.fn(async (person: any, groupIds: string[], _requireExisting: boolean) => {
      const { participantGroups } = storeModule!.useSplitStore.getState();
      return {
        person,
        groups: participantGroups.map((group) => ({
          ...group,
          memberPersonIds: groupIds.includes(group.id)
            ? [...new Set([...group.memberPersonIds, person.id])]
            : group.memberPersonIds.filter((id) => id !== person.id),
        })),
      };
    }),
    saveParticipantGroup: jest.fn(async (groupId: string | null, input: any) => {
      const current = storeModule!.useSplitStore.getState();
      const people = [...(current.people ?? [])];
      const restoredPersonIds: string[] = [];
      const createdPeople: any[] = [];
      const memberPersonIds = new Set<string>(input.memberPersonIds);
      for (const rawName of input.newPersonNames ?? []) {
        const name = rawName.trim().replace(/\s+/g, " ");
        let person = people.find((entry: any) => entry.name.toLowerCase() === name.toLowerCase());
        if (!person) {
          person = { id: `mock-person-${name.toLowerCase()}`, name, createdAt: "2026-01-01", updatedAt: "2026-01-01" };
          people.push(person);
          createdPeople.push(person);
        } else if (person.archivedAt) {
          const restored = { ...person, archivedAt: null, updatedAt: "2026-01-02" };
          const index = people.findIndex((entry: any) => entry.id === restored.id);
          people[index] = restored;
          person = restored;
          restoredPersonIds.push(restored.id);
        }
        memberPersonIds.add(person.id);
      }
      const previous = (current.participantGroups ?? []).find((entry) => entry.id === groupId);
      const group = previous
        ? { ...previous, ...input, id: previous.id, memberPersonIds: [...memberPersonIds], newPersonNames: undefined, usageCount: previous.usageCount, createdAt: previous.createdAt, updatedAt: "2026-01-02" }
        : { ...input, id: "mock-group", name: input.name, memberPersonIds: [...memberPersonIds], usageCount: 0, createdAt: "2026-01-02", updatedAt: "2026-01-02", newPersonNames: undefined };
      return { group, people: [...createdPeople, ...people.filter((person) => restoredPersonIds.includes(person.id))] };
    }),
  };

  const actualDomain = jest.requireActual("../../domain");
  let idCounter = 0;

  const domainMocks = {
    buildClipboardSummary: jest.fn(() => "summary output"),
    buildPdfExportData: jest.fn(() => ({
      fileName: "split-bill-2026-04-04.pdf",
    })),
    computeSettlement: jest.fn(() => ({
      ok: true,
      data: {
        currency: "EUR",
        totalCents: 1000,
        itemBreakdown: [],
        people: [
          {
            participantId: "ana",
            name: "Ana",
            isPayer: true,
            paidCents: 1000,
            consumedCents: 500,
            netCents: 500,
          },
          {
            participantId: "bruno",
            name: "Bruno",
            isPayer: false,
            paidCents: 0,
            consumedCents: 500,
            netCents: -500,
          },
        ],
        transfers: [],
      },
    })),
    createId: jest.fn(() => `generated-${++idCounter}`),
    parsePastedItems: jest.fn(
      () =>
        options?.parseResult ?? {
          items: [
            { name: "Imported apples", price: "1.25" },
            { name: "Imported pears", price: "2.75" },
          ],
          warnings: [
            { code: "ignored-paste-lines", message: "Ignored 1 pasted line." },
          ],
        },
    ),
    rebalancePercentAllocations: jest.fn(
      (allocations: any[], participantId: string, nextValue: string) => {
        if (typeof options?.rebalanceResult !== "undefined") {
          return options.rebalanceResult;
        }
        return actualDomain.rebalancePercentAllocations(
          allocations,
          participantId,
          nextValue,
        );
      },
    ),
  };
  const reminderMocks = {
    ensureReminderPermission: jest.fn(async () => true),
    scheduleReminder: jest.fn(async () => ({
      notificationId: "reminder-notification",
    })),
    cancelReminder: jest.fn(async () => undefined),
    cancelReminderState: jest.fn(async () => undefined),
    reconcileScheduledReminders: jest.fn(async (records: any[]) => ({
      records,
      changed: false,
    })),
  };
  const telemetryMocks = {
    rememberItemOrigins: jest.fn(),
    syncDraftItemOrigins: jest.fn(),
    trackCustomTagCreated: jest.fn(async () => undefined),
    trackDefaultTagRemoved: jest.fn(async () => undefined),
    trackSplitFlowCompleted: jest.fn(async () => undefined),
  };

  jest.doMock("../../storage/records", () => ({ ...storageMocks, saveOwnerProfileAndLinkedRecords: storageMocks.persistOwnerProfile }));
  jest.doMock("../../storage/directory", () => ({
    getPeople: async () => ({ people: fixture.people, ownerPersonId: fixture.ownerPersonId, profileSetupCompleted: fixture.profileSetupCompleted }),
    getGroups: async () => fixture.participantGroups,
    saveDirectoryPerson: jest.fn(async () => undefined),
    deleteParticipantGroup: jest.fn(async () => undefined),
  }));
  const membershipMocks = {
    listRecordIdsForPerson: jest.fn(async () => []),
    listLegacyRecordIdsForPerson: jest.fn(async () => []),
    listPersonNameConflicts: jest.fn(async () => []),
  };
  jest.doMock("../../storage/personMemberships", () => membershipMocks);
  jest.doMock("../../storage/personIdentityMigration", () => ({ migratePersonIdentity: jest.fn(async () => undefined) }));
  jest.doMock("../../storage/personDeletion", () => ({ deleteSavedPerson: async (personId: string) => {
    const state = storeModule!.useSplitStore.getState();
    const person = state.people.find((entry) => entry.id === personId);
    if (!person) return { result: "missing" };
    const used = (await state.getPersonDeletionImpact(personId)).used;
    return used ? { result: "archived", person: { ...person, archivedAt: "now" } }
      : { result: "deleted", photoUri: person.photoUri };
  } }));
  jest.doMock("../../storage/settings", () => ({
    ...jest.requireActual("../../storage/settings"),
    initializeSettingsStorage: storageMocks.initializeSettingsStorage,
    getAppSettings: storageMocks.getAppSettings,
    saveAppSettings: storageMocks.saveAppSettings,
  }));
  const actualDevice = jest.requireActual("../../lib/device");
  jest.doMock("../../lib/device", () => ({
    ...actualDevice,
    getDeviceLocale: () => "en-US",
  }));
  jest.doMock("../../domain", () => ({
    ...actualDomain,
    ...domainMocks,
  }));
  const restoredReminders = jest.fn(async () => ({ pending: false, changed: false }));
  jest.doMock("./backupReminders", () => ({ reconcileBackupReminders: restoredReminders }));
  jest.doMock("./reminders", () => ({
    ...jest.requireActual("./reminders"),
    ...reminderMocks,
  }));
  jest.doMock("../../lib/telemetry", () => telemetryMocks);

  let storeModule: typeof import("./store");
  jest.isolateModules(() => {
    storeModule = require("./store");
  });

  return {
    storeModule: storeModule!,
    restoredReminders,
    storageMocks,
    membershipMocks,
    domainMocks,
    reminderMocks,
    telemetryMocks,
  };
}

async function loadReadyStore(options?: {
  record?: any;
  listRecords?: any[];
  recordById?: any | null;
  parseResult?: {
    items: Array<{ name: string; price: string }>;
    warnings: Array<{ code: string; message: string }>;
  };
  rebalanceResult?: any[] | null;
}) {
  const record = options?.record ?? createRecord();
  const loaded = await loadStore({
    listRecords: options?.listRecords ?? [record],
    recordById: options?.recordById,
    parseResult: options?.parseResult,
    rebalanceResult: options?.rebalanceResult,
  });

  loaded.storeModule.useSplitStore.setState({
    ready: true,
    people: [{ id: "fixture-owner", name: "You", createdAt: "now", updatedAt: "now" }],
    ownerPersonId: "fixture-owner",
    records: options?.listRecords ?? [record],
    activeRecordId: record.id,
  });

  return {
    ...loaded,
    record,
  };
}

describe("split store", () => {
  it("saves new group people and group metadata together", async () => {
    const { storeModule, storageMocks } = await loadStore();
    storeModule.useSplitStore.setState({
      ...settingsFixture({
        ownerName: "You", ownerProfileImageUri: "", balanceFeatureEnabled: true, defaultCurrency: "EUR",
        splitListAmountDisplay: "remaining", customCurrencies: [], people: [],
      }),
    } as any);
    const saved = await storeModule.useSplitStore.getState().addParticipantGroup(
      "Roomies", [], { description: "Shared home", icon: "home", color: "mint" }, ["Ana", "Bruno"],
    );
    const settings = storeModule.useSplitStore.getState();
    expect(saved).toBe(true);
    expect(settings.people?.map((person) => person.name)).toEqual(["Ana", "Bruno"]);
    expect(settings.participantGroups?.[0]).toMatchObject({
      name: "Roomies", description: "Shared home", icon: "home", color: "mint",
      memberPersonIds: settings.people?.map((person) => person.id),
    });
    expect(storageMocks.saveParticipantGroup).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ name: "Roomies", newPersonNames: ["Ana", "Bruno"] }),
    );
  });

  it("saves person appearance and memberships while preserving the linked participant identity", async () => {
    const record = createRecord({
      id: "person-linked-record",
      values: { ...createValues(), participants: [
        { id: "ana-local", name: "Ana", personId: "person-ana" },
        { id: "bruno-local", name: "Bruno" },
      ] },
    });
    const { storeModule, storageMocks } = await loadStore({ listRecords: [record] });
    const person = { id: "person-ana", name: "Ana", createdAt: "2026-01-01", updatedAt: "2026-01-01", photoUri: null, color: "mint" as const };
    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      ...settingsFixture({ ownerName: "You", ownerProfileImageUri: "", balanceFeatureEnabled: true, defaultCurrency: "EUR", language: "en", splitListAmountDisplay: "remaining", customCurrencies: [], people: [person], participantGroups: [] }),
    } as any);

    const result = await storeModule.useSplitStore.getState().savePerson({ personId: person.id, name: "Ana Maria", photoUri: "file:///ana.jpg", color: "#12abef", groupIds: [] });

    expect(result).toEqual({ ok: true, personId: person.id });
    expect(storeModule.useSplitStore.getState().people?.[0]).toMatchObject({ name: "Ana Maria", photoUri: "file:///ana.jpg", color: "#12abef" });
    const updated = storeModule.useSplitStore.getState().records[0]!;
    expect(updated.values.participants[0]).toMatchObject({ id: "ana-local", name: "Ana Maria", personId: person.id });
    expect(updated.values.participants[1]).toEqual(record.values.participants[1]);
    expect(storageMocks.savePersonAndLinkedRecords).toHaveBeenCalledWith(expect.objectContaining({ id: person.id, name: "Ana Maria" }), [], true);
  });

  it("returns an existing-person match and blocks split participant rename collisions", async () => {
    const record = createRecord({ values: { ...createValues(), participants: [
      { id: "ana-local", name: "Ana", personId: "person-ana" },
      { id: "bruno-local", name: "Bruno" },
    ] } });
    const { storeModule } = await loadStore({ listRecords: [record] });
    const people = [
      { id: "person-ana", name: "Ana", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
      { id: "person-old", name: "Carla", archivedAt: "2026-02-01", createdAt: "2026-01-01", updatedAt: "2026-02-01" },
    ];
    storeModule.useSplitStore.setState({
      ready: true, records: [record],
      ...settingsFixture({ ownerName: "You", ownerProfileImageUri: "", balanceFeatureEnabled: true, defaultCurrency: "EUR", language: "en", splitListAmountDisplay: "remaining", customCurrencies: [], people, participantGroups: [] }),
    } as any);

    await expect(storeModule.useSplitStore.getState().savePerson({ personId: null, name: "  CARLA ", photoUri: null, color: "orange", groupIds: [] })).resolves.toEqual({ ok: false, reason: "duplicate", personId: "person-old" });
    await expect(storeModule.useSplitStore.getState().savePerson({ personId: "person-ana", name: "Bruno", photoUri: null, color: "orange", groupIds: [] })).resolves.toEqual({ ok: false, reason: "split-name-conflict", recordId: record.id });
    expect(storeModule.useSplitStore.getState().records[0]?.values.participants[0]?.name).toBe("Ana");
  });

  it("rejects new saved people that use the owner name or reserved You alias", async () => {
    const { storeModule } = await loadStore();
    const owner = { id: "owner-person", name: "Alice", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    storeModule.useSplitStore.setState({
      ...settingsFixture({
        ...storeModule.useSplitStore.getState().settings,
        ownerName: "Alice",
        ownerPersonId: owner.id,
        people: [owner],
      }),
    });

    await expect(storeModule.useSplitStore.getState().savePerson({ personId: null, name: "You", photoUri: null, color: "orange", groupIds: [] }))
      .resolves.toEqual({ ok: false, reason: "owner-alias", personId: owner.id });
    await expect(storeModule.useSplitStore.getState().savePerson({ personId: null, name: " Alice ", photoUri: null, color: "orange", groupIds: [] }))
      .resolves.toEqual({ ok: false, reason: "owner-alias", personId: owner.id });
  });

  it("archives people referenced by groups and permanently deletes unused people", async () => {
    const { storeModule } = await loadStore({ listRecords: [] });
    const used = { id: "used", name: "Ana", photoUri: "file:///ana.jpg", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    const unused = { id: "unused", name: "Bruno", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    const free = { id: "free", name: "Carla", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    const group = { id: "g1", name: "Roomies", memberPersonIds: ["used", "unused"], usageCount: 0, createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    storeModule.useSplitStore.setState({
      ready: true, records: [],
      ...settingsFixture({ ownerName: "You", ownerProfileImageUri: "", balanceFeatureEnabled: true, defaultCurrency: "EUR", language: "en", splitListAmountDisplay: "remaining", customCurrencies: [], people: [used, unused, free], participantGroups: [group] }),
    } as any);

    await expect(storeModule.useSplitStore.getState().removePerson("used")).resolves.toBe("archived");
    expect(storeModule.useSplitStore.getState().participantGroups?.[0]?.memberPersonIds).toEqual(["used", "unused"]);
    await expect(storeModule.useSplitStore.getState().removePerson("unused")).resolves.toBe("archived");
    await expect(storeModule.useSplitStore.getState().removePerson("free")).resolves.toBe("deleted");
    expect(storeModule.useSplitStore.getState().people?.map((person) => person.id)).not.toContain("free");
  });

  it("bootstraps, creates drafts, opens records, and removes records", async () => {
    const existing = createRecord({
      id: "draft-existing",
      status: "completed" as const,
      step: 5,
    });
    const fetched = createRecord({ id: "draft-fetched" });
    const { storeModule, storageMocks } = await loadStore({
      listRecords: [existing],
      recordById: fetched,
    });

    await storeModule.useSplitStore.getState().bootstrap();
    expect(storageMocks.initializeSettingsStorage).toHaveBeenCalledTimes(1);
    expect(storageMocks.initializeRecordsStorage).toHaveBeenCalledTimes(1);
    expect(storeModule.useSplitStore.getState().ready).toBe(true);
    expect(storeModule.useSplitStore.getState().activeRecordId).toBeNull();
    expect(storeModule.useSplitStore.getState().records).toEqual([]);
    expect(storageMocks.listRecords).not.toHaveBeenCalled();

    const created = await storeModule.useSplitStore.getState().createDraft();
    expect(created.id).toBe("generated-1");
    expect(storageMocks.saveRecord).toHaveBeenCalledWith(
      expect.objectContaining({ id: "generated-1" }),
    );

    const openedExisting = await storeModule.useSplitStore
      .getState()
      .openRecord("draft-existing");
    expect(openedExisting?.id).toBe("draft-existing");
    expect(storageMocks.getRecordById).toHaveBeenCalledWith("draft-existing");

    const openedFetched = await storeModule.useSplitStore
      .getState()
      .openRecord("draft-fetched");
    expect(openedFetched?.id).toBe("draft-fetched");

    await expect(
      storeModule.useSplitStore.getState().openRecord("missing"),
    ).resolves.toBeNull();

    await storeModule.useSplitStore.getState().removeRecord("draft-existing");
    expect(storageMocks.deleteRecord).toHaveBeenCalledWith("draft-existing");
  });

  it("does not activate a draft if its screen loses focus while it loads", async () => {
    const current = createRecord({ id: "current" });
    const fetched = createRecord({ id: "other" });
    const { storeModule, storageMocks } = await loadStore({ listRecords: [current] });
    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().openRecord("current");
    const deferred = createDeferred<any>();
    storageMocks.getRecordById.mockReturnValueOnce(deferred.promise);
    let focused = true;
    const opening = storeModule.useSplitStore.getState().openRecord("other", () => focused);
    focused = false;
    deferred.resolve(fetched);
    await opening;
    expect(storeModule.useSplitStore.getState().activeRecordId).toBe("current");
  });

  it("loads a record for actions without changing the active draft and keeps newer edits", async () => {
    const current = createRecord({ id: "current" });
    const fetched = createRecord({ id: "other" });
    const { storeModule, storageMocks } = await loadStore();
    storeModule.useSplitStore.setState({ records: [current], activeRecordId: current.id });
    const pending = createDeferred<typeof fetched>();
    storageMocks.getRecordById.mockReturnValueOnce(pending.promise);
    const load = storeModule.useSplitStore.getState().loadRecord("other");
    const edited = { ...fetched, values: { ...fetched.values, splitName: "Newer" } };
    storeModule.useSplitStore.setState({ records: [current, edited] });
    pending.resolve(fetched);
    expect((await load)?.values.splitName).toBe("Newer");
    expect(storeModule.useSplitStore.getState().activeRecordId).toBe("current");
  });

  it("releases full records on Home while preserving writes that are still pending", async () => {
    const record = createRecord({ id: "draft" });
    const { storeModule, storageMocks } = await loadReadyStore({ record });
    const pending = createDeferred<void>();
    storageMocks.saveRecord.mockReturnValueOnce(pending.promise);
    const saving = storeModule.useSplitStore.getState().updateParticipants((participants) => [...participants, { id: "carla", name: "Carla" }], record.id);
    storeModule.useSplitStore.getState().releaseInactiveRecords();
    expect(storeModule.useSplitStore.getState().records.map((entry) => entry.id)).toEqual([record.id]);
    pending.resolve();
    await saving;
    storeModule.useSplitStore.getState().releaseInactiveRecords();
    expect(storeModule.useSplitStore.getState().records).toEqual([]);
    expect(storeModule.useSplitStore.getState().activeRecordId).toBeNull();
  });

  it("saves only records whose reminders changed during reconciliation", async () => {
    const first = createRecord({ id: "first" });
    const second = createRecord({ id: "second" });
    const { storeModule, storageMocks, reminderMocks } = await loadReadyStore({ listRecords: [first, second] });
    const updated = { ...first, reminderState: { participantDebtReminders: {} } };
    reminderMocks.reconcileScheduledReminders.mockResolvedValueOnce({ records: [updated, second], changed: true, changedRecordIds: ["first"] });
    await storeModule.useSplitStore.getState().reconcileReminders();
    expect(storageMocks.saveRecord).toHaveBeenCalledTimes(1);
    expect(storageMocks.saveRecord).toHaveBeenCalledWith(updated);
    expect(storeModule.useSplitStore.getState().records.find((record) => record.id === "second")).toBe(second);
  });

  it.each([
    ["active", false],
    ["by ID", false],
    ["active", true],
    ["by ID", true],
  ] as const)("preserves restored reminder IDs when editing a loaded split %s (refresh failed: %s)", async (edit, refreshFails) => {
    const record = createRecord({ id: "restored" });
    const refreshed = { ...record, reminderState: {
      participantDebtReminders: {},
      splitReminder: {
        notificationId: "restored-id",
        scheduledForIso: "2099-01-01T10:00:00Z",
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
    } };
    const { storeModule, storageMocks, restoredReminders } = await loadReadyStore({ record, recordById: refreshed });
    if (refreshFails) storageMocks.getRecordById.mockRejectedValueOnce(new Error("refresh failed"));
    const started = createDeferred();
    const scheduled = createDeferred();
    restoredReminders.mockImplementationOnce(async () => {
      started.resolve();
      await scheduled.promise;
      return { changed: true, pending: false };
    });
    const state = storeModule.useSplitStore.getState();
    const reconciling = state.reconcileReminders();
    await started.promise;
    const editing = edit === "active" ? state.setStep(2) : state.markCompleted(record.id);
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
    scheduled.resolve();
    if (refreshFails) await expect(reconciling).rejects.toThrow("refresh failed");
    else await reconciling;
    await editing;
    expect(storageMocks.saveRecord.mock.calls.at(-1)?.[0].reminderState.splitReminder.notificationId).toBe("restored-id");
    expect(storeModule.useSplitStore.getState().records[0].reminderState?.splitReminder?.notificationId).toBe("restored-id");
  });

  it("blocks stale edits until all restored reminder IDs can be reloaded", async () => {
    const first = createRecord({ id: "first" });
    const second = createRecord({ id: "second" });
    const { storeModule, storageMocks, restoredReminders, reminderMocks } =
      await loadReadyStore({ listRecords: [first, second] });
    const state = storeModule.useSplitStore.getState();
    restoredReminders.mockResolvedValueOnce({ changed: true, pending: false });
    const restored = { ...first, reminderState: {
      participantDebtReminders: {},
      splitReminder: { notificationId: "restored-id", scheduledForIso: "2099-01-01T10:00:00Z" },
    } };
    storageMocks.getRecordById.mockResolvedValueOnce(restored)
      .mockRejectedValueOnce(new Error("second read failed"))
      .mockRejectedValueOnce(new Error("still unavailable"));
    await expect(state.reconcileReminders()).rejects.toThrow("second read failed");
    await expect(state.setStep(2)).rejects.toThrow("still unavailable");
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
    storageMocks.getRecordById.mockResolvedValueOnce(restored);
    await state.clearSplitReminder(first.id);
    expect(reminderMocks.cancelReminder).toHaveBeenCalledWith("restored-id");
  });

  it("retries reminder reconciliation without overwriting a concurrent edit", async () => {
    const first = createRecord({ id: "first" });
    const { storeModule, storageMocks, reminderMocks } = await loadReadyStore({ record: first });
    const deferred = createDeferred<any>();
    reminderMocks.reconcileScheduledReminders.mockReturnValueOnce(deferred.promise);
    const reconciling = storeModule.useSplitStore.getState().reconcileReminders();
    const edited = { ...first, values: { ...first.values, splitName: "Edited" } };
    storeModule.useSplitStore.setState({ records: [edited] });
    deferred.resolve({ records: [{ ...first, reminderState: { participantDebtReminders: {} } }], changed: true, changedRecordIds: ["first"] });
    await reconciling;
    expect(storeModule.useSplitStore.getState().records[0].values.splitName).toBe("Edited");
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
    expect(reminderMocks.reconcileScheduledReminders).toHaveBeenCalledTimes(2);
  });

  it("waits for reminder reconciliation before loading a split", async () => {
    const record = createRecord({ id: "waiting" });
    const { storeModule, storageMocks, reminderMocks } = await loadReadyStore({ recordById: record });
    storeModule.useSplitStore.setState({ records: [], activeRecordId: null });
    const deferred = createDeferred<any>();
    reminderMocks.reconcileScheduledReminders.mockReturnValueOnce(deferred.promise);
    const reconciling = storeModule.useSplitStore.getState().reconcileReminders();
    const opening = storeModule.useSplitStore.getState().openRecord("waiting");
    expect(storageMocks.getRecordById).not.toHaveBeenCalled();
    deferred.resolve({ records: [], changed: false, changedRecordIds: [] });
    await reconciling;
    expect((await opening)?.id).toBe("waiting");
    expect(storageMocks.getRecordById).toHaveBeenCalledWith("waiting");
  });

  it.each(["openRecord", "loadRecord"] as const)("reloads a split when reconciliation finishes during %s", async (method) => {
    const original = createRecord({ id: "waiting" });
    const refreshed = { ...original, values: { ...original.values, splitName: "Refreshed" } };
    const { storeModule, storageMocks, reminderMocks } = await loadReadyStore({ recordById: refreshed });
    storeModule.useSplitStore.setState({ records: [], activeRecordId: null });
    const read = createDeferred<any>();
    storageMocks.getRecordById.mockReturnValueOnce(read.promise);
    const opening = storeModule.useSplitStore.getState()[method]("waiting");
    await Promise.resolve();
    await Promise.resolve();
    const deferred = createDeferred<any>();
    reminderMocks.reconcileScheduledReminders.mockReturnValueOnce(deferred.promise);
    const reconciling = storeModule.useSplitStore.getState().reconcileReminders();
    deferred.resolve({ records: [], changed: false, changedRecordIds: [] });
    await reconciling;
    read.resolve(original);
    expect((await opening)?.values.splitName).toBe("Refreshed");
  });

  it("deletes an item from the requested draft after another draft becomes active", async () => {
    const first = createRecord({ id: "first" });
    const second = createRecord({ id: "second" });
    const { storeModule } = await loadStore({ listRecords: [first, second] });
    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(first.id);
    await storeModule.useSplitStore.getState().openRecord("second");
    await storeModule.useSplitStore.getState().removeItem(first.values.items[0].id, "first");
    const state = storeModule.useSplitStore.getState();
    expect(state.activeRecordId).toBe("second");
    expect(state.records.find((record) => record.id === "first")?.values.items.map((item) => item.id)).not.toContain(first.values.items[0].id);
    expect(state.records.find((record) => record.id === "second")?.values.items).toHaveLength(second.values.items.length);
  });

  it("completes the requested draft even after another draft becomes active", async () => {
    const first = createRecord({ id: "first" });
    const second = createRecord({ id: "second" });
    const { storeModule } = await loadStore({ listRecords: [first, second] });
    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(first.id);
    await storeModule.useSplitStore.getState().openRecord("second");
    await storeModule.useSplitStore.getState().markCompleted("first");
    const state = storeModule.useSplitStore.getState();
    expect(state.activeRecordId).toBe("second");
    expect(state.records.find((record) => record.id === "first")?.status).toBe("completed");
    expect(state.records.find((record) => record.id === "second")?.status).toBe(second.status);
  });

  it("changes the payer of the requested draft without changing the active draft", async () => {
    const first = createRecord({ id: "first" });
    const second = createRecord({ id: "second" });
    const { storeModule } = await loadStore({ listRecords: [first, second] });
    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(first.id);
    await storeModule.useSplitStore.getState().openRecord("second");
    await storeModule.useSplitStore.getState().setPayer("bruno", "first");
    const state = storeModule.useSplitStore.getState();
    expect(state.activeRecordId).toBe("second");
    expect(state.records.find((record) => record.id === "first")?.values.payerParticipantId).toBe("bruno");
    expect(state.records.find((record) => record.id === "second")?.values.payerParticipantId).toBe(second.values.payerParticipantId);
  });

  it("saves items to their requested draft while another draft is active", async () => {
    const first = createRecord({ id: "first" });
    const second = createRecord({ id: "second" });
    const { storeModule } = await loadStore({ listRecords: [first, second] });
    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(first.id);
    await storeModule.useSplitStore.getState().openRecord("second");
    const newItem = { ...first.values.items[0], id: "new-item", name: "New item" };
    await storeModule.useSplitStore.getState().createItem(newItem, "first");
    await storeModule.useSplitStore.getState().updateItemField("new-item", "price", "12.00", "first");
    const state = storeModule.useSplitStore.getState();
    expect(state.activeRecordId).toBe("second");
    expect(state.records.find((record) => record.id === "first")?.values.items.find((item) => item.id === "new-item")?.price).toBe("12.00");
    expect(state.records.find((record) => record.id === "second")?.values.items.some((item) => item.id === "new-item")).toBe(false);
  });

  it("updates participants in the requested draft while another draft is active", async () => {
    const first = createRecord({ id: "first" });
    const second = createRecord({ id: "second" });
    const { storeModule } = await loadStore({ listRecords: [first, second] });
    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(first.id);
    await storeModule.useSplitStore.getState().openRecord("second");
    await storeModule.useSplitStore.getState().updateParticipants((participants) => participants.filter((participant) => participant.id !== "bruno"), "first");
    const state = storeModule.useSplitStore.getState();
    expect(state.activeRecordId).toBe("second");
    expect(state.records.find((record) => record.id === "first")?.values.participants.map((person) => person.id)).toEqual(["ana"]);
    expect(state.records.find((record) => record.id === "second")?.values.participants).toEqual(second.values.participants);
  });

  it("keeps activeRecordId valid when overlapping createDraft calls both fail", async () => {
    const existing = createRecord({ id: "draft-existing" });
    const { storeModule, storageMocks } = await loadStore({
      listRecords: [existing],
    });

    let rejectFirstSave!: (error: Error) => void;
    let rejectSecondSave!: (error: Error) => void;
    storageMocks.saveRecord
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirstSave = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectSecondSave = reject;
          }),
      );

    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().openRecord(existing.id);
    const firstDraftPromise = storeModule.useSplitStore
      .getState()
      .createDraft();
    const secondDraftPromise = storeModule.useSplitStore
      .getState()
      .createDraft();

    rejectFirstSave(new Error("first-save-failed"));
    await expect(firstDraftPromise).rejects.toThrow("first-save-failed");

    rejectSecondSave(new Error("second-save-failed"));
    await expect(secondDraftPromise).rejects.toThrow("second-save-failed");

    const state = storeModule.useSplitStore.getState();
    expect(state.records.map((record) => record.id)).toEqual([
      "draft-existing",
    ]);
    expect(state.activeRecordId).toBe("draft-existing");
    expect(state.getActiveRecord()?.id).toBe("draft-existing");
  });

  it("updates persisted preferences independently of the profile", async () => {
    const { storeModule, storageMocks } = await loadStore();
    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().updateSettings({ balanceFeatureEnabled: false });
    expect(storeModule.useSplitStore.getState().settings.balanceFeatureEnabled).toBe(false);
    expect(storageMocks.saveAppSettings).toHaveBeenCalledWith({ balanceFeatureEnabled: false });
    expect(storageMocks.saveOwnerProfileAndLinkedRecords).not.toHaveBeenCalled();
    expect(selectSplitSettings(storeModule.useSplitStore.getState()).ownerName).toBe("You");
  });

  it("rolls back owner profile photo and group membership after a failed owner save", async () => {
    const owner = {
      id: "owner-person",
      name: "Ana",
      photoUri: "file:///owner-old.png",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    };
    const group = {
      id: "group-friends",
      name: "Friends",
      memberPersonIds: [owner.id],
      usageCount: 0,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    };
    const { storeModule, storageMocks } = await loadStore({
      settings: {
        ownerName: "Ana",
        ownerPersonId: owner.id,
        ownerProfileImageUri: "file:///owner-old.png",
        people: [owner],
        participantGroups: [group],
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        splitListAmountDisplay: "remaining",
        customCurrencies: [],
      },
    });
    await storeModule.useSplitStore.getState().bootstrap();
    storageMocks.saveOwnerProfileAndLinkedRecords.mockRejectedValueOnce(new Error("disk full"));

    await expect(storeModule.useSplitStore.getState().updateOwnerProfile({
      ownerName: "Alicia",
      ownerProfileImageUri: "file:///owner-new.png",
      groupIds: [],
    })).rejects.toThrow("disk full");

    expect(selectSplitSettings(storeModule.useSplitStore.getState())).toMatchObject({
      ownerName: "Ana",
      ownerProfileImageUri: "file:///owner-old.png",
      people: [owner],
      participantGroups: [group],
    });
  });

  it("publishes the renamed owner identity after the owner-name transaction commits", async () => {
    const { storeModule } = await loadStore();
    const owner = { id: "owner-person", name: "Alice", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    storeModule.useSplitStore.setState({
      ...settingsFixture({
        ...storeModule.useSplitStore.getState().settings,
        ownerName: "Alice",
        ownerPersonId: owner.id,
        people: [owner],
        participantGroups: [],
      }),
    });

    await storeModule.useSplitStore.getState().updateOwnerProfile({ ownerName: "Alicia" });

    expect(selectSplitSettings(storeModule.useSplitStore.getState()).ownerName).toBe("Alicia");
    expect(storeModule.useSplitStore.getState().people).toEqual([
      expect.objectContaining({ id: owner.id, name: "Alicia" }),
    ]);
  });

  it("serializes profile persistence so older snapshots cannot overwrite newer ones", async () => {
    const { storeModule, storageMocks } = await loadStore();
    const firstSave = createDeferred<void>();
    const secondSave = createDeferred<void>();
    storageMocks.saveOwnerProfileAndLinkedRecords
      .mockImplementationOnce(() => firstSave.promise)
      .mockImplementationOnce(() => secondSave.promise);

    await storeModule.useSplitStore.getState().bootstrap();
    const firstUpdate = storeModule.useSplitStore
      .getState()
      .updateOwnerProfile({ ownerName: "First" });
    const secondUpdate = storeModule.useSplitStore
      .getState()
      .updateOwnerProfile({ ownerName: "Second" });

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(selectSplitSettings(storeModule.useSplitStore.getState()).ownerName).toBe(
      "Second",
    );
    expect(storageMocks.saveOwnerProfileAndLinkedRecords).toHaveBeenCalledTimes(1);
    expect(storageMocks.saveOwnerProfileAndLinkedRecords).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ ownerName: "First" }),
    );

    firstSave.resolve();
    await firstUpdate;
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(storageMocks.saveOwnerProfileAndLinkedRecords).toHaveBeenCalledTimes(2);
    expect(storageMocks.saveOwnerProfileAndLinkedRecords).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ ownerName: "Second" }),
    );

    secondSave.resolve();
    await secondUpdate;
  });

  it("serializes tag additions behind pending settings saves", async () => {
    const { storeModule, storageMocks } = await loadStore();
    const firstSave = createDeferred<void>();
    storageMocks.saveAppSettings.mockImplementationOnce(
      () => firstSave.promise,
    );

    await storeModule.useSplitStore.getState().bootstrap();
    const settingsUpdate = storeModule.useSplitStore
      .getState()
      .updateSettings({ defaultCurrency: "USD" });
    const tagAdd = storeModule.useSplitStore
      .getState()
      .addTag("Work", null, "clay");

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(storageMocks.saveAppSettings).toHaveBeenCalledTimes(1);
    expect(storageMocks.saveAppSettings).toHaveBeenNthCalledWith(
      1,
      { defaultCurrency: "USD" },
    );

    firstSave.resolve();
    await settingsUpdate;
    await tagAdd;

    expect(storageMocks.saveAppSettings).toHaveBeenCalledTimes(2);
    expect(storageMocks.saveAppSettings).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        tags: expect.arrayContaining([
          expect.objectContaining({ label: "Work", icon: null, color: "clay" }),
        ]),
      }),
    );
  });

  it("serializes tag removals behind pending settings saves", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        tagIds: ["tag-groceries"],
      },
    });
    const { storeModule, storageMocks } = await loadStore({
      listRecords: [record],
    });
    const firstSave = createDeferred<void>();
    storageMocks.saveAppSettings.mockImplementationOnce(
      () => firstSave.promise,
    );

    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(record.id);
    const settingsUpdate = storeModule.useSplitStore
      .getState()
      .updateSettings({ defaultCurrency: "USD" });
    const tagRemove = storeModule.useSplitStore
      .getState()
      .removeTag("tag-groceries");

    firstSave.resolve();
    await settingsUpdate;
    await tagRemove;

    expect(storageMocks.saveAppSettings).toHaveBeenCalledTimes(1);
    expect(storageMocks.removeSplitTagAndUpdateSettings).toHaveBeenCalledWith(
      "tag-groceries",
      expect.objectContaining({
        tags: expect.not.arrayContaining([
          expect.objectContaining({ id: "tag-groceries" }),
        ]),
      }),
    );
    expect(storeModule.useSplitStore.getState().records[0].values.tagIds).toEqual([]);
  });

  it("preserves concurrent record edits when tag deletion finishes", async () => {
    const record = createRecord({ values: { ...createValues(), tagIds: ["tag-groceries"], splitName: "Before" } });
    const { storeModule, storageMocks } = await loadReadyStore({ record });
    const pending = createDeferred<void>();
    storageMocks.removeSplitTagAndUpdateSettings.mockReturnValueOnce(pending.promise);
    const removal = storeModule.useSplitStore.getState().removeTag("tag-groceries");
    await Promise.resolve();
    storeModule.useSplitStore.setState((state) => ({ records: state.records.map((entry) => ({ ...entry, values: { ...entry.values, splitName: "Changed while saving" } })) }));
    pending.resolve();
    await removal;
    expect(storeModule.useSplitStore.getState().records[0].values).toMatchObject({ splitName: "Changed while saving", tagIds: [] });
  });

  it("keeps tag settings and loaded records intact after tag deletion fails", async () => {
    const record = createRecord({ values: { ...createValues(), tagIds: ["tag-groceries"] } });
    const { storeModule, storageMocks } = await loadReadyStore({ record });
    storageMocks.removeSplitTagAndUpdateSettings.mockRejectedValueOnce(new Error("disk full"));
    await expect(storeModule.useSplitStore.getState().removeTag("tag-groceries")).rejects.toThrow("disk full");
    expect(storeModule.useSplitStore.getState().records[0].values.tagIds).toEqual(["tag-groceries"]);
    expect(storeModule.useSplitStore.getState().settings.tags).toEqual(expect.arrayContaining([expect.objectContaining({ id: "tag-groceries" })]));
  });

  it("persists current records when a delayed owner-name settings save starts", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        participants: [
          { id: "owner", name: "You" },
          { id: "bruno", name: "Bruno" },
        ],
        payerParticipantId: "owner",
      },
    });
    const { storeModule, storageMocks } = await loadStore({
      listRecords: [record],
    });
    const firstSave = createDeferred<void>();
    storageMocks.saveAppSettings.mockImplementationOnce(
      () => firstSave.promise,
    );

    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(record.id);
    const firstUpdate = storeModule.useSplitStore
      .getState()
      .updateSettings({ defaultCurrency: "USD" });
    const ownerUpdate = storeModule.useSplitStore
      .getState()
      .updateOwnerProfile({ ownerName: "Tiago" });

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await storeModule.useSplitStore.getState().updateRecordDetails(record.id, {
      splitName: "Edited while queued",
      tagIds: ["tag-restaurant"],
    });

    firstSave.resolve();
    await firstUpdate;
    await ownerUpdate;

    expect(storeModule.useSplitStore.getState().records[0].values.splitName).toBe("Edited while queued");
    expect(storageMocks.saveOwnerProfileAndLinkedRecords).toHaveBeenCalledWith({ ownerName: "Tiago" });
  });

  it("renames owner references in stored records when the profile name changes", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        participants: [
          { id: "owner", name: "You" },
          { id: "bruno", name: "Bruno" },
        ],
        payerParticipantId: "owner",
      },
    });
    const { storeModule, storageMocks, telemetryMocks } = await loadStore({
      listRecords: [record],
    });

    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(record.id);
    await storeModule.useSplitStore.getState().updateOwnerProfile({
      ownerName: "Tiago Luiz",
    });

    expect(
      storeModule.useSplitStore.getState().records[0]?.values.participants,
    ).toEqual([
      { id: "owner", name: "Tiago Luiz" },
      { id: "bruno", name: "Bruno" },
    ]);
    expect(storageMocks.saveOwnerProfileAndLinkedRecords).toHaveBeenCalledWith({ ownerName: "Tiago Luiz" });
  });

  it("rejects a blank owner name before changing settings or records", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        participants: [
          { id: "owner", name: "" },
          { id: "bruno", name: "Bruno" },
        ],
      },
    });
    const { storeModule, storageMocks, telemetryMocks } = await loadStore({
      listRecords: [record],
    });

    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(record.id);
    await expect(storeModule.useSplitStore.getState().updateOwnerProfile({
      ownerName: "   ",
    })).rejects.toThrow("Invalid person name: required");

    expect(storeModule.useSplitStore.getState().records[0]).toMatchObject(
      record,
    );
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
  });

  it.each(["   ", "A".repeat(26), " yOu "])("rejects the same invalid name in profile and People saves: %j", async (name) => {
    const { storeModule } = await loadStore();
    await storeModule.useSplitStore.getState().bootstrap();
    const before = storeModule.useSplitStore.getState().settings;
    await expect(storeModule.useSplitStore.getState().updateOwnerProfile({ ownerName: name, profileSetupCompleted: true })).rejects.toThrow();
    expect(storeModule.useSplitStore.getState().settings).toEqual(before);
    const result = await storeModule.useSplitStore.getState().savePerson({ personId: null, name, photoUri: null, color: "orange", groupIds: [] });
    expect(result.ok).toBe(false);
    expect(storeModule.useSplitStore.getState().settings).toEqual(before);
  });

  it("checks archived-name collisions in both profile and People saves", async () => {
    const { storeModule } = await loadStore();
    await storeModule.useSplitStore.getState().bootstrap();
    const state = storeModule.useSplitStore.getState();
    const archived = { id: "archived-ana", name: "Ana Silva", archivedAt: "2026-01-01", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    storeModule.useSplitStore.setState({ ...settingsFixture({ ...state.settings, people: [...(state.people ?? []), archived] }) });
    await expect(storeModule.useSplitStore.getState().updateOwnerProfile({ ownerName: "  ANA   SILVA " })).rejects.toThrow("Owner name conflicts with a saved person");
    await expect(storeModule.useSplitStore.getState().savePerson({ personId: null, name: "  ANA   SILVA ", photoUri: null, color: "orange", groupIds: [] })).resolves.toEqual({ ok: false, reason: "duplicate", personId: archived.id });
  });

  it("ignores blank participant names while still renaming owner aliases", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        participants: [
          { id: "empty", name: "" },
          { id: "owner", name: "You" },
        ],
        payerParticipantId: "owner",
      },
    });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(record.id);
    await storeModule.useSplitStore.getState().updateOwnerProfile({
      ownerName: "Tiago Luiz",
    });

    expect(
      storeModule.useSplitStore.getState().records[0]?.values.participants,
    ).toEqual([
      { id: "empty", name: "" },
      { id: "owner", name: "Tiago Luiz" },
    ]);
  });

  it("does not rewrite records when the owner name stays the same", async () => {
    const record = createRecord();
    const { storeModule, storageMocks, telemetryMocks } = await loadStore({
      listRecords: [record],
    });

    await storeModule.useSplitStore.getState().bootstrap();
    await storeModule.useSplitStore.getState().loadRecord(record.id);
    await storeModule.useSplitStore.getState().updateOwnerProfile({ ownerName: "You" });

    expect(storeModule.useSplitStore.getState().records[0]).toMatchObject(
      record,
    );
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
  });

  it("handles missing owner settings and rename passes with no owner aliases in records", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        participants: [
          { id: "ana", name: "Ana" },
          { id: "bruno", name: "Bruno" },
        ],
      },
    });
    const { storeModule, storageMocks } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: undefined,
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        splitListAmountDisplay: "remaining",
        customCurrencies: [],
      } as any),
    });

    await storeModule.useSplitStore.getState().updateSettings({
      balanceFeatureEnabled: false,
    });
    expect(storeModule.useSplitStore.getState().records[0]).toEqual(record);

    await storeModule.useSplitStore.getState().updateOwnerProfile({
      ownerName: "Tiago Luiz",
    });
    expect(
      storeModule.useSplitStore.getState().records[0]?.values.participants,
    ).toEqual([
      { id: "ana", name: "Ana" },
      { id: "bruno", name: "Bruno" },
    ]);
    expect(storageMocks.saveOwnerProfileAndLinkedRecords).toHaveBeenCalledWith({ ownerName: "Tiago Luiz" });
  });

  it("updates split metadata and falls back to the default currency when blank", async () => {
    const record = createRecord();
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "GBP",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore.getState().updateDraftMeta("Trip", "usd");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.splitName,
    ).toBe("Trip");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.currency,
    ).toBe("USD");

    const longName =
      "12345678901234567890123456789012345678901234567890123456789012345";
    await storeModule.useSplitStore.getState().updateDraftMeta(longName, "eur");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.splitName,
    ).toBe(longName.slice(0, 64));

    await storeModule.useSplitStore.getState().updateDraftMeta("Trip", "   ");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.currency,
    ).toBe("GBP");
  });

  it("updates split details by id without changing currency, rates, step, or reminders", async () => {
    const exchangeRatesByPair = {
      "USD:EUR": {
        fromCurrency: "USD",
        toCurrency: "EUR",
        rate: 0.92,
        updatedAt: "2026-01-01T12:00:00.000Z",
      },
    };
    const record = createRecord({
      id: "details-record",
      step: 5,
      status: "draft",
      values: {
        ...createValues(),
        splitName: "Old dinner",
        currency: "USD",
        exchangeRate: 1.2,
        exchangeRatesByPair,
        tagIds: ["tag-groceries"],
      },
      reminderState: {
        splitReminder: {
          scheduledForIso: "2026-02-01T10:00:00.000Z",
          notificationId: "split-reminder",
          createdAt: "2026-01-01T10:00:00.000Z",
          updatedAt: "2026-01-01T10:00:00.000Z",
        },
        participantDebtReminders: {},
      },
    });
    const { storeModule, storageMocks } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: null,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
        tags: [
          {
            id: "tag-groceries",
            label: "Groceries",
            icon: "cart",
            color: "mint",
            builtIn: true,
          },
          {
            id: "tag-restaurant",
            label: "Restaurant",
            icon: "utensils",
            color: "orange",
            builtIn: true,
          },
        ],
      }),
    });

    await storeModule.useSplitStore
      .getState()
      .updateRecordDetails("details-record", {
        splitName: "Updated dinner",
        tagIds: ["tag-restaurant", "missing"],
      });

    const updated = storeModule.useSplitStore
      .getState()
      .records.find((entry) => entry.id === "details-record");
    expect(updated?.values.splitName).toBe("Updated dinner");
    expect(updated?.values.tagIds).toEqual(["tag-restaurant"]);
    expect(updated?.values.currency).toBe("USD");
    expect(updated?.values.exchangeRate).toBe(1.2);
    expect(updated?.values.exchangeRatesByPair).toEqual(exchangeRatesByPair);
    expect(updated?.step).toBe(5);
    expect(updated?.reminderState?.splitReminder?.notificationId).toBe(
      "split-reminder",
    );
    expect(storageMocks.saveRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "details-record",
        values: expect.objectContaining({
          splitName: "Updated dinner",
          currency: "USD",
          tagIds: ["tag-restaurant"],
        }),
      }),
    );
  });

  it("keeps completed split status when only split details change", async () => {
    const completedAt = "2026-04-05T10:00:00.000Z";
    const record = createRecord({
      id: "completed-details-record",
      status: "completed",
      step: 6,
      completedAt,
      values: {
        ...createValues(),
        splitName: "Old dinner",
        tagIds: ["tag-groceries"],
      },
    });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
        tags: [
          {
            id: "tag-restaurant",
            label: "Restaurant",
            icon: "utensils",
            color: "orange",
            builtIn: true,
          },
        ],
      }),
    });

    await storeModule.useSplitStore.getState().updateRecordDetails(record.id, {
      splitName: "Updated dinner",
      tagIds: ["tag-restaurant"],
      splitDate: "2026-03-01",
      invoicePhotoUri: "file:///invoice.jpg",
      invoicePhotoName: "market-receipt.jpg",
      invoicePhotoSize: 2516582,
    });

    expect(storeModule.useSplitStore.getState().records[0]).toMatchObject({
      status: "completed",
      completedAt,
      values: expect.objectContaining({
        splitName: "Updated dinner",
        tagIds: ["tag-restaurant"],
        splitDate: "2026-03-01",
        invoicePhotoUri: "file:///invoice.jpg",
        invoicePhotoName: "market-receipt.jpg",
        invoicePhotoSize: 2516582,
      }),
    });
    const values = storeModule.useSplitStore.getState().records[0].values;
    await storeModule.useSplitStore.getState().updateDraftMeta(values.splitName!, values.currency, values.exchangeRate, values.exchangeRatesByPair, values.tagIds, "2026-03-02", "file:///new.jpg", "new-receipt.jpg", 1024);
    expect(storeModule.useSplitStore.getState().records[0]).toMatchObject({
      status: "completed", completedAt,
      values: { splitDate: "2026-03-02", invoicePhotoUri: "file:///new.jpg", invoicePhotoName: "new-receipt.jpg", invoicePhotoSize: 1024 },
    });
  });

  it("persists setup details, invoice and next step in one record write", async () => {
    const record = createRecord({ step: 1 });
    const { storeModule, storageMocks } = await loadStore({ listRecords: [record] });
    storeModule.useSplitStore.setState({ records: [record], activeRecordId: record.id });
    const photo = "invoice-photos/receipt.jpg";

    await storeModule.useSplitStore.getState().updateDraftMeta("Trip", "EUR", undefined, undefined, [], undefined, photo, "receipt.jpg", 128, record.id, 2);

    expect(storageMocks.saveRecord).toHaveBeenCalledTimes(1);
    expect(storageMocks.saveRecord).toHaveBeenCalledWith(expect.objectContaining({
      step: 2,
      values: expect.objectContaining({ splitName: "Trip", invoicePhotoUri: photo }),
    }));
  });

  it("saves selected split tags and manages tag deletion across existing records", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        tagIds: ["tag-groceries", "custom-tag"],
      },
    });
    const { storeModule, storageMocks, telemetryMocks } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
        tags: [
          {
            id: "tag-groceries",
            label: "Groceries",
            icon: "cart",
            color: "mint",
            builtIn: true,
          },
          {
            id: "custom-tag",
            label: "Birthday",
            icon: "heart",
            color: "orange",
          },
        ],
      }),
    });

    await storeModule.useSplitStore
      .getState()
      .updateDraftMeta("Tagged", "EUR", undefined, undefined, [
        "tag-groceries",
        "missing",
      ]);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.tagIds,
    ).toEqual(["tag-groceries"]);

    await expect(
      storeModule.useSplitStore.getState().addTag(" Birthday "),
    ).resolves.toBe(false);
    await expect(
      storeModule.useSplitStore.getState().addTag("Work", null, "clay"),
    ).resolves.toBe(true);
    await expect(
      storeModule.useSplitStore
        .getState()
        .addTag("Spain", "custom:🇪🇸", "orange"),
    ).resolves.toBe(true);
    expect(telemetryMocks.trackCustomTagCreated).toHaveBeenCalledWith({
      iconType: "none",
    });
    expect(telemetryMocks.trackCustomTagCreated).toHaveBeenCalledWith({
      iconType: "custom",
    });
    expect(storeModule.useSplitStore.getState().settings.tags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Work", icon: null, color: "clay" }),
        expect.objectContaining({
          label: "Spain",
          icon: "custom:🇪🇸",
          color: "orange",
        }),
      ]),
    );

    await storeModule.useSplitStore.getState().removeTag("tag-groceries");
    expect(telemetryMocks.trackDefaultTagRemoved).toHaveBeenCalledTimes(1);
    expect(storeModule.useSplitStore.getState().settings.tags).toEqual(
      expect.not.arrayContaining([
        expect.objectContaining({ id: "tag-groceries" }),
      ]),
    );
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.tagIds,
    ).toEqual([]);
    expect(storageMocks.removeSplitTagAndUpdateSettings).toHaveBeenCalledWith(
      "tag-groceries", expect.objectContaining({ tags: expect.not.arrayContaining([expect.objectContaining({ id: "tag-groceries" })]) }),
    );
  });

  it("builds clipboard preview from the current settlement state", async () => {
    const record = createRecord({
      settlementState: {
        settledParticipantIds: ["bruno"],
      },
    });
    const { storeModule, domainMocks } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    expect(storeModule.getClipboardSummaryPreview(record)).toBe(
      "summary output",
    );
    expect(domainMocks.buildClipboardSummary).toHaveBeenCalledWith(
      record.values,
      "en-US",
      {
        settledParticipantIds: ["bruno"],
      },
    );
  });

  it("builds clipboard preview with an empty settled list when settlement state is missing", async () => {
    const record = createRecord({
      settlementState: undefined,
    });
    const { storeModule, domainMocks } = await loadStore({
      listRecords: [record],
    });

    expect(storeModule.getClipboardSummaryPreview(record)).toBe(
      "summary output",
    );
    expect(domainMocks.buildClipboardSummary).toHaveBeenCalledWith(
      record.values,
      "en-US",
      {
        settledParticipantIds: [],
      },
    );
  });

  it("bootstraps with no records and preserves the active record when deleting another entry", async () => {
    const record = createRecord({ id: "draft-active" });
    const other = createRecord({ id: "draft-other" });
    const { storeModule } = await loadStore({
      listRecords: [],
    });

    await storeModule.useSplitStore.getState().bootstrap();
    expect(storeModule.useSplitStore.getState().activeRecordId).toBeNull();

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record, other],
      activeRecordId: "draft-active",
    });

    await storeModule.useSplitStore.getState().removeRecord("draft-other");
    expect(storeModule.useSplitStore.getState().activeRecordId).toBe(
      "draft-active",
    );
  });

  it.each([false, true])("cancels the persisted notification during deletion (cache refresh failed: %s)", async (refreshFails) => {
    const record = createRecord({ id: "deleting" });
    const refreshed = {
      ...record,
      reminderState: {
        participantDebtReminders: {},
        splitReminder: {
          notificationId: "restored-before-delete",
          scheduledForIso: "2099-01-01T10:00:00Z",
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        },
      },
    };
    const { storeModule, storageMocks, reminderMocks, restoredReminders } =
      await loadReadyStore({ record, recordById: refreshed });
    if (refreshFails) storageMocks.getRecordById.mockRejectedValueOnce(new Error("refresh failed"));
    const started = createDeferred();
    const scheduled = createDeferred();
    restoredReminders.mockImplementationOnce(async () => {
      started.resolve();
      await scheduled.promise;
      return { changed: true, pending: false };
    });
    const state = storeModule.useSplitStore.getState();
    const reconciling = state.reconcileReminders();
    await started.promise;
    const deleting = state.removeRecord(record.id);
    await Promise.resolve();
    await Promise.resolve();
    expect(storageMocks.deleteRecord).not.toHaveBeenCalled();
    scheduled.resolve();
    if (refreshFails) await expect(reconciling).rejects.toThrow("refresh failed");
    else await reconciling;
    await deleting;
    expect(storageMocks.deleteRecord).toHaveBeenCalledWith(record.id);
    expect(reminderMocks.cancelReminderState).toHaveBeenCalledWith(refreshed.reminderState);
    expect(storeModule.useSplitStore.getState().records).toHaveLength(0);
  });

  it("cleans up reminders for a deleted split that is not loaded in memory", async () => {
    const archived = createRecord({ id: "archived" });
    const { storeModule, storageMocks, reminderMocks } = await loadStore({ recordById: archived });
    storeModule.useSplitStore.setState({ ready: true, records: [], activeRecordId: null });
    await storeModule.useSplitStore.getState().removeRecord("archived");
    expect(storageMocks.getRecordById).not.toHaveBeenCalled();
    expect(reminderMocks.cancelReminderState).toHaveBeenCalledWith(archived.reminderState);
    expect(storageMocks.deleteRecord).toHaveBeenCalledWith("archived");
  });

  it("marks an owner rename as pending until its failed transaction rolls back", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    const pending = createDeferred<void>();
    storageMocks.saveOwnerProfileAndLinkedRecords.mockReturnValueOnce(pending.promise);
    const saving = storeModule.useSplitStore.getState().updateOwnerProfile({ ownerName: "Alex" });
    expect(storeModule.useSplitStore.getState().ownerNameWritesPending).toBe(1);
    pending.reject(new Error("disk full"));
    await expect(saving).rejects.toThrow("disk full");
    expect(storeModule.useSplitStore.getState().ownerNameWritesPending).toBe(0);
    expect(selectSplitSettings(storeModule.useSplitStore.getState()).ownerName).toBe("You");
  });

  it("counts archived references while honoring newer in-memory participant edits", async () => {
    const { storeModule, membershipMocks: memberships } = await loadStore();
    memberships.listRecordIdsForPerson.mockResolvedValue(["unloaded", "removed"]);
    memberships.listLegacyRecordIdsForPerson.mockResolvedValue(["legacy"]);
    const person = { id: "ana-person", name: "Ana", createdAt: "now", updatedAt: "now" };
    const removed = createRecord({ id: "removed", values: { ...createValues(), participants: [{ id: "other", name: "Other", personId: "other" }] } });
    const added = createRecord({ id: "added", values: { ...createValues(), participants: [{ id: "ana", name: "Ana", personId: person.id }] } });
    storeModule.useSplitStore.setState((state) => ({ ...settingsFixture({ ...state.settings, people: [person] }), records: [removed, added] }));
    await expect(storeModule.useSplitStore.getState().getPersonDeletionImpact(person.id)).resolves.toEqual({ used: true, splitCount: 3, groupCount: 0 });
  });

  it("rejects person names conflicting with unloaded history and reports the split name", async () => {
    const { storeModule, membershipMocks } = await loadStore();
    membershipMocks.listPersonNameConflicts.mockResolvedValue([{ id: "old", splitName: "Old dinner" }]);
    storeModule.useSplitStore.setState((state) => ({ ...settingsFixture({ ...state.settings, people: [] }), records: [] }));
    await expect(storeModule.useSplitStore.getState().savePerson({ personId: null, name: "Bruno", photoUri: null, color: "orange", groupIds: [] })).resolves.toEqual({ ok: false, reason: "split-name-conflict", recordId: "old", splitName: "Old dinner" });
  });

  it("uses a newer loaded participant list when a stored conflict has been removed", async () => {
    const { storeModule, membershipMocks } = await loadStore();
    membershipMocks.listPersonNameConflicts.mockResolvedValue([{ id: "changed", splitName: "Dinner" }]);
    const changed = createRecord({ id: "changed", values: { ...createValues(), participants: [{ id: "other", name: "Carla", personId: "carla" }] } });
    storeModule.useSplitStore.setState((state) => ({ ...settingsFixture({ ...state.settings, people: [] }), records: [changed] }));
    const result = await storeModule.useSplitStore.getState().savePerson({ personId: null, name: "Bruno", photoUri: null, color: "orange", groupIds: [] });
    expect(result.ok).toBe(true);
  });

  it("reassigns the active record when the current one is removed and another record remains", async () => {
    const first = createRecord({
      id: "draft-first",
      updatedAt: "2026-04-04T10:00:00.000Z",
    });
    const second = createRecord({
      id: "draft-second",
      updatedAt: "2026-04-04T09:00:00.000Z",
    });
    const { storeModule } = await loadStore({
      listRecords: [first, second],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [first, second],
      activeRecordId: "draft-first",
    });

    await storeModule.useSplitStore.getState().removeRecord("draft-first");
    expect(storeModule.useSplitStore.getState().activeRecordId).toBe(
      "draft-second",
    );
  });

  it("clears the active record when the last remaining record is removed", async () => {
    const only = createRecord({ id: "draft-only" });
    const { storeModule } = await loadStore({
      listRecords: [only],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [only],
      activeRecordId: "draft-only",
    });

    await storeModule.useSplitStore.getState().removeRecord("draft-only");
    expect(storeModule.useSplitStore.getState().activeRecordId).toBeNull();
  });

  it("updates steps and participant ownership fields on the active record", async () => {
    const { storeModule } = await loadReadyStore();
    await storeModule.useSplitStore.getState().setStep(2);
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.step).toBe(
      2,
    );

    await storeModule.useSplitStore
      .getState()
      .updateParticipants([{ id: "solo", name: "Solo" }]);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .participants,
    ).toEqual([expect.objectContaining({ id: "solo", name: "Solo", personId: expect.any(String) })]);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .payerParticipantId,
    ).toBe("");
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.step).toBe(
      2,
    );

    await storeModule.useSplitStore.getState().setPayer("solo");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .payerParticipantId,
    ).toBe("solo");
  });

  it("links the reserved You alias to the configured owner identity", async () => {
    const { storeModule, storageMocks } = await loadReadyStore({ record: createRecord({ values: { ...createValues(), participants: [], payerParticipantId: "" } }) });
    const owner = { id: "owner-id", name: "Alice", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    storeModule.useSplitStore.setState((state) => ({ ...settingsFixture({ ...state.settings, ownerName: "Alice", ownerPersonId: owner.id, people: [owner] }) }));

    await storeModule.useSplitStore.getState().updateParticipants([{ id: "owner-local", name: "You" }]);

    expect(storeModule.useSplitStore.getState().getActiveRecord()?.values.participants).toEqual([
      { id: "owner-local", name: "You", personId: owner.id },
    ]);
    expect(storageMocks.saveRecord).toHaveBeenCalledWith(expect.objectContaining({ values: expect.objectContaining({ participants: [{ id: "owner-local", name: "You", personId: owner.id }] }) }));
  });

  it("optimistically updates payer selection before persistence finishes", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    const saveDeferred = createDeferred();
    storageMocks.saveRecord.mockImplementationOnce(() => saveDeferred.promise);

    const updatePromise = storeModule.useSplitStore
      .getState()
      .setPayer("bruno");

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .payerParticipantId,
    ).toBe("bruno");

    saveDeferred.resolve();
    await updatePromise;
    expect(storageMocks.saveRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({
          payerParticipantId: "bruno",
        }),
      }),
    );
  });

  it("publishes a new participant only with a global identity before persistence resolves", async () => {
    const { storeModule, storageMocks } = await loadReadyStore({ record: createRecord({ values: { ...createValues(), participants: [], payerParticipantId: "" } }) });
    const saveDeferred = createDeferred();
    storageMocks.saveRecord.mockImplementationOnce(() => saveDeferred.promise);
    const updatePromise = storeModule.useSplitStore.getState().updateParticipants([{ id: "new-local", name: "New Person" }]);
    const participant = storeModule.useSplitStore.getState().getActiveRecord()!.values.participants[0];
    expect(participant).toMatchObject({ id: "new-local", name: "New Person", personId: expect.any(String) });
    expect(storeModule.useSplitStore.getState().people.some((person) => person.id === participant.personId)).toBe(false);
    saveDeferred.resolve(undefined);
    await updatePromise;
  });

  it("rolls back optimistic payer selection when persistence fails", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    const saveError = new Error("write failed");
    storageMocks.saveRecord.mockRejectedValueOnce(saveError);

    await expect(
      storeModule.useSplitStore.getState().setPayer("bruno"),
    ).rejects.toThrow("write failed");

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .payerParticipantId,
    ).toBe("ana");
  });

  it("creates, updates, and removes items on the active record", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    await storeModule.useSplitStore.getState().createItem({
      id: "item-created",
      name: "Created here",
      price: "1.00",
      category: "",
      splitMode: "even",
      allocations: [
        {
          participantId: "solo",
          evenIncluded: true,
          shares: "1",
          percent: "100",
          percentLocked: false,
        },
      ],
    });
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.some((item) => item.id === "item-created"),
    ).toBe(true);

    await storeModule.useSplitStore.getState().saveItemSplit("item-even", {
      ...storeModule.useSplitStore.getState().getActiveRecord()!.values
        .items[0],
      splitMode: "shares",
      allocations: [
        {
          participantId: "ana",
          evenIncluded: true,
          shares: "3",
          percent: "75",
          percentLocked: false,
        },
        {
          participantId: "bruno",
          evenIncluded: true,
          shares: "1",
          percent: "25",
          percentLocked: false,
        },
      ],
    });
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[0],
    ).toEqual(
      expect.objectContaining({
        id: "item-even",
        splitMode: "shares",
        allocations: expect.arrayContaining([
          expect.objectContaining({ participantId: "ana", shares: "3" }),
          expect.objectContaining({ participantId: "bruno", shares: "1" }),
        ]),
      }),
    );

    await storeModule.useSplitStore
      .getState()
      .updateItemField("item-even", "name", "Updated milk");
    await storeModule.useSplitStore
      .getState()
      .updateItemField("item-even", "price", "9.99");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[0],
    ).toEqual(expect.objectContaining({ name: "Updated milk", price: "9.99" }));

    await storeModule.useSplitStore.getState().removeItem("item-even");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.some((item) => item.id === "item-even"),
    ).toBe(false);
    expect(storageMocks.saveRecord).toHaveBeenCalled();
  });

  it("returns the repaired ID when a new item's requested ID is already in use", async () => {
    const { storeModule, domainMocks } = await loadReadyStore();
    domainMocks.createId
      .mockReturnValueOnce("item-even")
      .mockReturnValueOnce("item-id-repaired");

    const createdItemId = await storeModule.useSplitStore
      .getState()
      .createItem({
        id: "item-even",
        name: "New item with a collision",
        price: "1.00",
        category: "",
        splitMode: "even",
        allocations: [],
      });

    expect(createdItemId).toBe("item-id-repaired");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.find((item) => item.id === createdItemId),
    ).toMatchObject({ name: "New item with a collision" });
  });

  it("rejects duplicate names at the store boundary for new items", async () => {
    const { storeModule } = await loadReadyStore();
    const before = storeModule.useSplitStore.getState().getActiveRecord()!;
    await expect(
      storeModule.useSplitStore.getState().createItem({
        ...before.values.items[0],
        id: "item-duplicate-create",
        name: " milk ",
        price: "8.00",
        category: "Bakery",
      }),
    ).rejects.toThrow("duplicate-item-name");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items,
    ).toEqual(before.values.items);
  });

  it("blocks new duplicate renames but allows editing a historical duplicate in place", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        items: [
          ...createValues().items,
          {
            ...createValues().items[0],
            id: "item-old-duplicate",
            name: " milk ",
            price: "8.00",
            category: "Bakery",
          },
        ],
      },
    });
    const { storeModule } = await loadReadyStore({ record });
    await expect(
      storeModule.useSplitStore
        .getState()
        .updateItemField("item-shares", "name", "MILK"),
    ).rejects.toThrow("duplicate-item-name");
    await expect(
      storeModule.useSplitStore
        .getState()
        .updateItemField("item-old-duplicate", "price", "9.00"),
    ).resolves.toBeUndefined();
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.find((item) => item.id === "item-old-duplicate"),
    ).toEqual(expect.objectContaining({ name: " milk ", price: "9.00" }));
  });

  it("updates split allocations across even, shares, and percent modes", async () => {
    const { storeModule, record, domainMocks } = await loadReadyStore();
    await storeModule.useSplitStore
      .getState()
      .toggleEvenIncluded("item-even", "ana");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[0]
        .allocations[0]?.evenIncluded,
    ).toBe(false);

    await storeModule.useSplitStore
      .getState()
      .setItemSplitMode("item-even", "percent");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[0]
        ?.splitMode,
    ).toBe("percent");
    await storeModule.useSplitStore
      .getState()
      .setItemSplitMode("item-even", "shares");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[0]
        ?.splitMode,
    ).toBe("shares");
    await storeModule.useSplitStore
      .getState()
      .setItemSplitMode("item-even", "even");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[0]
        ?.splitMode,
    ).toBe("even");

    await storeModule.useSplitStore
      .getState()
      .setItemSharesValue("item-shares", "ana", "7");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[1]
        .allocations[0]?.shares,
    ).toBe("7");

    const didChangePercent = await storeModule.useSplitStore
      .getState()
      .setItemPercentValue("item-percent", "ana", "100");
    expect(didChangePercent).toBe(true);
    expect(domainMocks.rebalancePercentAllocations).toHaveBeenCalled();

    const storeWithRejectedPercent = await loadReadyStore({
      record,
      rebalanceResult: null,
    });
    await expect(
      storeWithRejectedPercent.storeModule.useSplitStore
        .getState()
        .setItemPercentValue("item-percent", "ana", "70"),
    ).resolves.toBe(false);

    await storeModule.useSplitStore
      .getState()
      .resetItemAllocations("item-percent");
    await storeModule.useSplitStore
      .getState()
      .resetItemAllocations("item-shares");
    await storeModule.useSplitStore
      .getState()
      .resetItemAllocations("item-even");

    await storeModule.useSplitStore
      .getState()
      .focusOnlyParticipant("item-even", "ana");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items[0]?.allocations.map(
          (allocation) => allocation.evenIncluded,
        ),
    ).toEqual([true, false]);

    await storeModule.useSplitStore
      .getState()
      .focusOnlyParticipant("item-shares", "ana");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items[1]?.allocations.map((allocation) => allocation.shares),
    ).toEqual(["1", "0"]);

    await storeModule.useSplitStore
      .getState()
      .focusOnlyParticipant("item-percent", "ana");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items[2]?.allocations.map((allocation) => allocation.percent),
    ).toEqual(["100", "0"]);
  });

  it("imports pasted items into the active record", async () => {
    const { storeModule, domainMocks } = await loadReadyStore();
    const appendResult = await storeModule.useSplitStore
      .getState()
      .importPastedList("ignored text", "append");
    expect(domainMocks.parsePastedItems).toHaveBeenCalledWith("ignored text");
    expect(appendResult.importedCount).toBe(2);
    expect(appendResult.skippedDuplicateCount).toBe(0);
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.some((item) => item.name === "Imported apples"),
    ).toBe(true);

    const replaceResult = await storeModule.useSplitStore
      .getState()
      .importPastedList("replace text", "replace");
    expect(replaceResult.importedCount).toBe(2);
    expect(replaceResult.skippedDuplicateCount).toBe(0);
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.map((item) => item.name),
    ).toEqual(["Imported apples", "Imported pears"]);
  });

  it("merges imported items by normalized same-name matches", async () => {
    const record = createRecord();
    const { storeModule } = await loadReadyStore({
      record,
      parseResult: {
        items: [
          { name: " milk ", price: "1.00" },
          { name: "Imported pears", price: "2.75" },
          { name: "imported   pears", price: "2.25" },
        ],
        warnings: [],
      },
    });

    const result = await storeModule.useSplitStore
      .getState()
      .importPastedList("duplicate rows", "append");

    const itemNames =
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.map((item) => item.name) ?? [];
    expect(
      itemNames.filter((name) => name.trim().toLowerCase() === "milk"),
    ).toHaveLength(1);
    expect(itemNames.filter((name) => name === "Imported pears")).toHaveLength(
      1,
    );
    const items =
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items ??
      [];
    expect(items.find((item) => item.name === "Milk")?.price).toBe("4.50");
    expect(items.find((item) => item.name === "Imported pears")?.price).toBe(
      "5.00",
    );
    expect(result.warningMessages).not.toContain(
      "Ignored 2 duplicate imported items.",
    );
    expect(result.importedCount).toBe(2);
    expect(result.skippedDuplicateCount).toBe(0);
  });

  it("preserves invalid items and accepts adjustments to calculable over-limit totals", async () => {
    const values = createValues();
    const record = createRecord({ values: { ...values, items: [
      { ...values.items[0], id: "milk", name: "Milk", price: "invalid" },
      { ...values.items[0], id: "bread", name: "Bread", price: "1000001.00" },
    ] } });
    const { storeModule } = await loadReadyStore({ record, parseResult: {
      items: [{ name: "Milk", price: "1.00" }, { name: "Bread", price: "-2.00" }], warnings: [],
    } });
    const result = await storeModule.useSplitStore.getState().importPastedList("items", "append");
    const items = storeModule.useSplitStore.getState().getActiveRecord()!.values.items;
    expect(items.find((item) => item.name === "Milk")?.price).toBe("invalid");
    expect(items.find((item) => item.name === "Bread")?.price).toBe("999999.00");
    expect(result.warningCodes).toContain("invalid-existing-item");
  });

  it("silently deletes existing items when an import merge reaches zero", async () => {
    const record = createRecord();
    const { storeModule } = await loadReadyStore({
      record,
      parseResult: {
        items: [{ name: "milk", price: "-3.50" }],
        warnings: [],
      },
    });

    const result = await storeModule.useSplitStore
      .getState()
      .importPastedList("invalid merge", "append");

    const items =
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items ??
      [];
    expect(items.some((item) => item.name === "Milk")).toBe(false);
    expect(result.importedCount).toBe(1);
    expect(result.warningCodes).not.toContain("invalid-merge-amount");
    expect(result.warningMessages).toEqual([]);
  });

  it("preserves participant order and payer when participants change", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        participants: [],
        payerParticipantId: "zara",
      },
    });
    const { storeModule } = await loadReadyStore({ record });

    await storeModule.useSplitStore.getState().updateParticipants([
      { id: "zara", name: "Zara" },
      { id: "ana", name: "Ana" },
      { id: "mike", name: "mike" },
    ]);

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .participants,
    ).toEqual([
      expect.objectContaining({ id: "zara", name: "Zara", personId: expect.any(String) }),
      expect.objectContaining({ id: "ana", name: "Ana", personId: expect.any(String) }),
      expect.objectContaining({ id: "mike", name: "mike", personId: expect.any(String) }),
    ]);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .payerParticipantId,
    ).toBe("zara");
  });

  it("marks the active record as completed", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    await storeModule.useSplitStore.getState().markCompleted();
    expect(storeModule.useSplitStore.getState().getActiveRecord()).toEqual(
      expect.objectContaining({ status: "completed", step: 6 }),
    );
    expect(storageMocks.saveRecord).toHaveBeenCalled();
  });

  it("reopens a completed split as draft when value edits change the record", async () => {
    const completedRecord = createRecord({
      status: "completed",
      step: 6,
      completedAt: "2026-04-05T10:00:00.000Z",
    });
    const { storeModule } = await loadReadyStore({ record: completedRecord });

    await storeModule.useSplitStore.getState().createItem({
      id: "item-added-after-settled",
      name: "Dessert",
      price: "7.25",
      category: "",
      splitMode: "even",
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
    });

    expect(storeModule.useSplitStore.getState().getActiveRecord()).toEqual(
      expect.objectContaining({
        status: "draft",
        completedAt: null,
        step: 5,
      }),
    );
  });

  it("keeps completed status for settlement-only edits", async () => {
    const completedRecord = createRecord({
      status: "completed",
      step: 6,
      completedAt: "2026-04-05T10:00:00.000Z",
      settlementState: {
        settledParticipantIds: ["bruno"],
      },
    });
    const { storeModule } = await loadReadyStore({ record: completedRecord });

    await storeModule.useSplitStore.getState().toggleParticipantPaid("bruno");

    expect(storeModule.useSplitStore.getState().getActiveRecord()).toEqual(
      expect.objectContaining({
        status: "completed",
        step: 6,
      }),
    );
  });

  it("does not reopen completed status for no-op value edits", async () => {
    const completedRecord = createRecord({
      status: "completed",
      step: 6,
      completedAt: "2026-04-05T10:00:00.000Z",
    });
    const { storeModule } = await loadReadyStore({ record: completedRecord });

    await storeModule.useSplitStore
      .getState()
      .updateItemField("item-even", "name", "Milk");

    expect(storeModule.useSplitStore.getState().getActiveRecord()).toEqual(
      expect.objectContaining({
        status: "completed",
        completedAt: "2026-04-05T10:00:00.000Z",
        step: 6,
      }),
    );
  });

  it("marks and reverts paid settlement state for the active record", async () => {
    const record = createRecord();
    const { storeModule, storageMocks } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore.getState().toggleParticipantPaid("bruno");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual(["bruno"]);

    storeModule.useSplitStore.setState((state) => ({ ...settingsFixture({ ...state.settings, balanceFeatureEnabled: false }) }));
    storageMocks.saveRecord.mockClear();
    await storeModule.useSplitStore.getState().toggleParticipantPaid("bruno");
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.settlementState.settledParticipantIds).toEqual(["bruno"]);
    await storeModule.useSplitStore.getState().revertBillPaid();
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.settlementState.settledParticipantIds).toEqual(["bruno"]);
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
    storeModule.useSplitStore.setState((state) => ({ records: state.records.map((entry) => ({ ...entry, settlementState: { ...entry.settlementState, settledParticipantIds: [] } })) }));
    await storeModule.useSplitStore.getState().markBillPaid();
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.settlementState.settledParticipantIds).toEqual([]);
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
    storeModule.useSplitStore.setState((state) => ({ records: state.records.map((entry) => ({ ...entry, settlementState: { ...entry.settlementState, settledParticipantIds: ["bruno"] } })) }));
    storeModule.useSplitStore.setState((state) => ({ ...settingsFixture({ ...state.settings, balanceFeatureEnabled: true }) }));

    await storeModule.useSplitStore.getState().toggleParticipantPaid("bruno");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);

    await storeModule.useSplitStore.getState().markBillPaid();
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual(["bruno"]);

    await storeModule.useSplitStore.getState().revertBillPaid();
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);
  });

  it("optimistically updates participant paid state before persistence finishes", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    const saveDeferred = createDeferred();
    storageMocks.saveRecord.mockImplementationOnce(() => saveDeferred.promise);

    const updatePromise = storeModule.useSplitStore
      .getState()
      .toggleParticipantPaid("bruno");

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual(["bruno"]);

    saveDeferred.resolve();
    await updatePromise;
  });

  it("optimistically marks and reverts the bill paid before persistence finishes", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    const markSave = createDeferred();
    const revertSave = createDeferred();
    storageMocks.saveRecord
      .mockImplementationOnce(() => markSave.promise)
      .mockImplementationOnce(() => revertSave.promise);

    const markPromise = storeModule.useSplitStore.getState().markBillPaid();

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual(["bruno"]);

    markSave.resolve();
    await markPromise;

    const revertPromise = storeModule.useSplitStore.getState().revertBillPaid();

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);

    revertSave.resolve();
    await revertPromise;
  });

  it("rolls back optimistic participant paid state when persistence fails", async () => {
    const { storeModule, storageMocks } = await loadReadyStore();
    storageMocks.saveRecord.mockRejectedValueOnce(new Error("write failed"));

    await expect(
      storeModule.useSplitStore.getState().toggleParticipantPaid("bruno"),
    ).rejects.toThrow("write failed");

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);
  });

  it("does not cancel removed reminders when optimistic persistence fails", async () => {
    const record = createRecord({
      reminderState: {
        participantDebtReminders: {
          bruno: {
            notificationId: "participant-reminder",
            scheduledForIso: "2099-01-01T10:00:00.000Z",
            createdAt: "2026-04-04T10:00:00.000Z",
            updatedAt: "2026-04-04T10:00:00.000Z",
          },
        },
      },
    });
    const { storeModule, storageMocks, reminderMocks } = await loadReadyStore({
      record,
    });
    storageMocks.saveRecord.mockRejectedValueOnce(new Error("write failed"));

    await expect(
      storeModule.useSplitStore.getState().toggleParticipantPaid("bruno"),
    ).rejects.toThrow("write failed");

    expect(reminderMocks.cancelReminder).not.toHaveBeenCalled();
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.reminderState
        ?.participantDebtReminders.bruno,
    ).toEqual(
      expect.objectContaining({
        notificationId: "participant-reminder",
      }),
    );
  });

  it("keeps a newer optimistic mutation when an older persistence call fails", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-04T10:00:00.000Z"));
    try {
      const { storeModule, storageMocks } = await loadReadyStore();
      const firstSave = createDeferred();
      storageMocks.saveRecord
        .mockImplementationOnce(() => firstSave.promise)
        .mockResolvedValueOnce(undefined);

      const firstPromise = storeModule.useSplitStore
        .getState()
        .toggleParticipantPaid("bruno");
      expect(
        storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
          .settledParticipantIds,
      ).toEqual(["bruno"]);

      jest.setSystemTime(new Date("2026-04-04T10:00:01.000Z"));
      await storeModule.useSplitStore.getState().toggleParticipantPaid("bruno");
      expect(
        storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
          .settledParticipantIds,
      ).toEqual([]);

      firstSave.reject(new Error("stale write failed"));
      await expect(firstPromise).rejects.toThrow("stale write failed");

      expect(
        storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
          .settledParticipantIds,
      ).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not change activeRecordId when rolling back optimistic content", async () => {
    const firstRecord = createRecord({ id: "draft-first" });
    const secondRecord = createRecord({ id: "draft-second" });
    const { storeModule, storageMocks } = await loadReadyStore({
      record: firstRecord,
      listRecords: [firstRecord, secondRecord],
    });
    storageMocks.saveRecord.mockRejectedValueOnce(new Error("write failed"));

    const updatePromise = storeModule.useSplitStore
      .getState()
      .toggleParticipantPaid("bruno");
    storeModule.useSplitStore.setState({ activeRecordId: "draft-second" });

    await expect(updatePromise).rejects.toThrow("write failed");

    expect(storeModule.useSplitStore.getState().activeRecordId).toBe(
      "draft-second",
    );
  });

  it("sets and clears split reminders for a specific record", async () => {
    const record = createRecord();
    const { storeModule, reminderMocks } = await loadReadyStore({ record });
    const scheduledForIso = "2099-01-01T10:00:00.000Z";

    await storeModule.useSplitStore
      .getState()
      .setSplitReminder(record.id, scheduledForIso);

    expect(reminderMocks.ensureReminderPermission).toHaveBeenCalled();
    expect(reminderMocks.scheduleReminder).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "split",
        draftId: record.id,
        scheduledForIso,
      }),
    );
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.reminderState
        ?.splitReminder,
    ).toEqual(
      expect.objectContaining({
        notificationId: "reminder-notification",
        scheduledForIso,
      }),
    );

    await storeModule.useSplitStore.getState().clearSplitReminder(record.id);
    expect(reminderMocks.cancelReminder).toHaveBeenCalledWith(
      "reminder-notification",
    );
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.reminderState
        ?.splitReminder,
    ).toBeUndefined();
  });

  it("sets a participant debt reminder and auto-cancels it when that debt is settled", async () => {
    const record = createRecord();
    const { storeModule, reminderMocks } = await loadReadyStore({ record });
    const scheduledForIso = "2099-01-01T10:00:00.000Z";

    await storeModule.useSplitStore
      .getState()
      .setParticipantDebtReminder(record.id, "bruno", scheduledForIso);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.reminderState
        ?.participantDebtReminders.bruno,
    ).toEqual(
      expect.objectContaining({
        notificationId: "reminder-notification",
        scheduledForIso,
      }),
    );

    await storeModule.useSplitStore.getState().toggleParticipantPaid("bruno");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.reminderState
        ?.participantDebtReminders.bruno,
    ).toBeUndefined();
    expect(reminderMocks.cancelReminder).toHaveBeenCalledWith(
      "reminder-notification",
    );
  });

  it("cancels a participant reminder when updateParticipants removes that participant", async () => {
    const record = createRecord({ reminderState: { participantDebtReminders: {
      bruno: { notificationId: "bruno-reminder", scheduledForIso: "2099-01-01T10:00:00.000Z", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
    } } });
    const { storeModule, reminderMocks, domainMocks } = await loadReadyStore({ record });
    domainMocks.computeSettlement.mockReturnValue({ ok: true, data: { people: [] } });

    await storeModule.useSplitStore.getState().updateParticipants([{ id: "ana", name: "Ana" }]);

    expect(reminderMocks.cancelReminder).toHaveBeenCalledWith("bruno-reminder");
  });

  it("cancels reminders pruned by a group addition after the split save succeeds", async () => {
    const record = createRecord({ reminderState: { participantDebtReminders: {
      bruno: { notificationId: "bruno-reminder", scheduledForIso: "2099-01-01T10:00:00.000Z", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
    } } });
    const { storeModule, reminderMocks, domainMocks } = await loadReadyStore({ record });
    const person = { id: "person-cara", name: "Cara", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    storeModule.useSplitStore.setState({ ...settingsFixture({
      ...storeModule.useSplitStore.getState().settings,
      people: [person],
      participantGroups: [{ id: "group-roomies", name: "Roomies", memberPersonIds: [person.id], usageCount: 0, createdAt: "2026-01-01", updatedAt: "2026-01-01" }],
    }) });
    domainMocks.computeSettlement.mockReturnValue({ ok: true, data: { people: [
      { participantId: "ana", name: "Ana", isPayer: true, netCents: 100 },
      { participantId: "generated-1", name: "Cara", isPayer: false, netCents: -100 },
    ] } });

    await storeModule.useSplitStore.getState().addParticipantsFromGroup("group-roomies");

    expect(storeModule.useSplitStore.getState().getActiveRecord()?.reminderState?.participantDebtReminders.bruno).toBeUndefined();
    expect(reminderMocks.cancelReminder).toHaveBeenCalledWith("bruno-reminder");
  });

  it("does not cancel reminders pruned by a group addition when the split save fails", async () => {
    const record = createRecord({ reminderState: { participantDebtReminders: {
      bruno: { notificationId: "bruno-reminder", scheduledForIso: "2099-01-01T10:00:00.000Z", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
    } } });
    const { storeModule, storageMocks, reminderMocks, domainMocks } = await loadReadyStore({ record });
    const person = { id: "person-cara", name: "Cara", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
    storeModule.useSplitStore.setState({ ...settingsFixture({
      ...storeModule.useSplitStore.getState().settings,
      people: [person],
      participantGroups: [{ id: "group-roomies", name: "Roomies", memberPersonIds: [person.id], usageCount: 0, createdAt: "2026-01-01", updatedAt: "2026-01-01" }],
    }) });
    domainMocks.computeSettlement.mockReturnValue({ ok: true, data: { people: [
      { participantId: "ana", name: "Ana", isPayer: true, netCents: 100 },
      { participantId: "generated-1", name: "Cara", isPayer: false, netCents: -100 },
    ] } });
    storageMocks.saveRecord.mockRejectedValueOnce(new Error("split save failed"));

    await expect(storeModule.useSplitStore.getState().addParticipantsFromGroup("group-roomies")).rejects.toThrow("split save failed");

    expect(reminderMocks.cancelReminder).not.toHaveBeenCalledWith("bruno-reminder");
  });

  it("clears split and participant reminders when the bill is marked as paid", async () => {
    const record = createRecord();
    const { storeModule, reminderMocks } = await loadReadyStore({ record });
    const scheduledForIso = "2099-01-01T10:00:00.000Z";

    await storeModule.useSplitStore
      .getState()
      .setSplitReminder(record.id, scheduledForIso);
    reminderMocks.scheduleReminder.mockResolvedValueOnce({
      notificationId: "participant-reminder",
    });
    await storeModule.useSplitStore
      .getState()
      .setParticipantDebtReminder(record.id, "bruno", scheduledForIso);

    await storeModule.useSplitStore.getState().markBillPaid();
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.reminderState,
    ).toEqual({
      participantDebtReminders: {},
    });
    expect(reminderMocks.cancelReminder).toHaveBeenCalledWith(
      "reminder-notification",
    );
    expect(reminderMocks.cancelReminder).toHaveBeenCalledWith(
      "participant-reminder",
    );
  });

  it("tracks paid settlement state for reverse settlements where the payer owes others", async () => {
    const record = createRecord();
    const { storeModule, domainMocks } = await loadStore({
      listRecords: [record],
    });

    domainMocks.computeSettlement.mockReturnValue({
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
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore.getState().markBillPaid();
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.settlementState.settledParticipantIds.sort(),
    ).toEqual(["bruno", "zoe"]);

    await storeModule.useSplitStore.getState().toggleParticipantPaid("zoe");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual(["bruno"]);
  });

  it("ignores paid toggles for non-debtors and clears settled ids when participants are removed", async () => {
    const record = createRecord({
      settlementState: {
        settledParticipantIds: ["bruno"],
      },
    });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore.getState().toggleParticipantPaid("ana");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual(["bruno"]);

    await storeModule.useSplitStore
      .getState()
      .updateParticipants([{ id: "ana", name: "Ana" }]);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);
  });

  it("drops stale settled ids when an edit changes who still owes money", async () => {
    const record = createRecord({
      settlementState: {
        settledParticipantIds: ["bruno"],
      },
    });
    const { storeModule, domainMocks } = await loadStore({
      listRecords: [record],
    });

    domainMocks.computeSettlement.mockReturnValue({
      ok: true,
      data: {
        currency: "EUR",
        totalCents: 1000,
        itemBreakdown: [],
        people: [
          {
            participantId: "ana",
            name: "Ana",
            isPayer: true,
            paidCents: 1000,
            consumedCents: 400,
            netCents: 600,
          },
          {
            participantId: "bruno",
            name: "Bruno",
            isPayer: false,
            paidCents: 0,
            consumedCents: 400,
            netCents: 0,
          },
          {
            participantId: "zoe",
            name: "Zoe",
            isPayer: false,
            paidCents: 0,
            consumedCents: 200,
            netCents: -200,
          },
        ],
        transfers: [],
      },
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore
      .getState()
      .updateItemField("item-even", "name", "Updated milk");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);
  });

  it("creates an empty settled state when an edited record had none", async () => {
    const record = createRecord({
      settlementState: undefined,
    });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore
      .getState()
      .updateItemField("item-even", "name", "Updated milk");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState,
    ).toEqual({
      settledParticipantIds: [],
    });
  });

  it("keeps bill-paid settlement empty when the current draft cannot be settled", async () => {
    const record = createRecord();
    const { storeModule, domainMocks } = await loadStore({
      listRecords: [record],
    });

    domainMocks.computeSettlement.mockReturnValueOnce({
      ok: false,
      errors: [],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore.getState().markBillPaid();
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);
  });

  it("keeps bill-paid settlement empty when the payer has no net balance", async () => {
    const record = createRecord();
    const { storeModule, domainMocks } = await loadStore({
      listRecords: [record],
    });

    domainMocks.computeSettlement.mockReturnValue({
      ok: true,
      data: {
        currency: "EUR",
        totalCents: 0,
        itemBreakdown: [],
        people: [
          {
            participantId: "ana",
            name: "Ana",
            isPayer: true,
            paidCents: 0,
            consumedCents: 0,
            netCents: 0,
          },
          {
            participantId: "bruno",
            name: "Bruno",
            isPayer: false,
            paidCents: 0,
            consumedCents: 0,
            netCents: 0,
          },
        ],
        transfers: [],
      },
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
      ...settingsFixture({
        ownerName: "You",
        ownerProfileImageUri: "",
        balanceFeatureEnabled: true,
        defaultCurrency: "EUR",
        language: "en", splitListAmountDisplay: "remaining",
        customCurrencies: [],
      }),
    });

    await storeModule.useSplitStore.getState().markBillPaid();
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.settlementState
        .settledParticipantIds,
    ).toEqual([]);
  });

  it("keeps the payer when updated participants still contain that participant and ignores unmatched allocation edits", async () => {
    const record = createRecord();
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    await storeModule.useSplitStore.getState().updateParticipants([
      { id: "ana", name: "Ana" },
      { id: "bruno", name: "Bruno" },
      { id: "carla", name: "Carla" },
    ]);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .payerParticipantId,
    ).toBe("ana");
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.step).toBe(
      1,
    );

    const beforeToggle = storeModule.useSplitStore
      .getState()
      .getActiveRecord()
      ?.values.items[0].allocations.map((entry) => entry.evenIncluded);
    await storeModule.useSplitStore
      .getState()
      .toggleEvenIncluded("item-even", "missing");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items[0].allocations.map((entry) => entry.evenIncluded),
    ).toEqual(beforeToggle);

    const beforeShares = storeModule.useSplitStore
      .getState()
      .getActiveRecord()
      ?.values.items[1].allocations.map((entry) => entry.shares);
    await storeModule.useSplitStore
      .getState()
      .setItemSharesValue("item-shares", "missing", "9");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items[1].allocations.map((entry) => entry.shares),
    ).toEqual(beforeShares);
  });

  it("falls back to payer when participants stay valid but the payer is cleared", async () => {
    const record = createRecord({ step: 4 });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    await storeModule.useSplitStore.getState().updateParticipants([
      { id: "ana-2", name: "Ana" },
      { id: "bruno-2", name: "Bruno" },
    ]);

    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values
        .payerParticipantId,
    ).toBe("");
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.step).toBe(
      3,
    );
  });

  it("keeps the draft on participants until the user explicitly advances, even when participant data is already valid", async () => {
    const record = createRecord({
      step: 1,
      values: {
        ...createRecord().values,
        participants: [
          { id: "ana", name: "Ana" },
          { id: "bruno", name: "Bruno" },
        ],
        payerParticipantId: "",
        items: [],
      },
    });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    await storeModule.useSplitStore.getState().updateParticipants([
      { id: "ana", name: "Ana" },
      { id: "bruno", name: "Bruno" },
    ]);

    expect(storeModule.useSplitStore.getState().getActiveRecord()?.step).toBe(
      1,
    );

    await storeModule.useSplitStore.getState().setStep(2);
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.step).toBe(
      2,
    );
  });

  it("falls back to participants when a stored draft step is non-finite", async () => {
    const record = createRecord({
      step: Number.NaN,
      values: {
        ...createValues(),
        participants: [
          { id: "ana", name: "Ana" },
          { id: "bruno", name: "Bruno" },
        ],
        payerParticipantId: "",
        items: [],
      },
    });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    await storeModule.useSplitStore
      .getState()
      .updateParticipants(record.values.participants);
    expect(storeModule.useSplitStore.getState().getActiveRecord()?.step).toBe(
      1,
    );
  });

  it("focuses percent allocations onto one participant and keeps append imports from blank existing items", async () => {
    const record = createRecord({
      values: {
        ...createValues(),
        items: [
          ...createValues().items,
          {
            id: "blank",
            name: "",
            price: "",
            splitMode: "even" as const,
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
    });
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    await storeModule.useSplitStore
      .getState()
      .focusOnlyParticipant("item-percent", "ana");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[2]
        .allocations,
    ).toEqual([
      expect.objectContaining({
        participantId: "ana",
        percent: "100",
        percentLocked: true,
      }),
      expect.objectContaining({
        participantId: "bruno",
        percent: "0",
        percentLocked: false,
      }),
    ]);

    await storeModule.useSplitStore
      .getState()
      .importPastedList("ignored text", "append");
    expect(
      storeModule.useSplitStore
        .getState()
        .getActiveRecord()
        ?.values.items.some((item) => item.id === "blank"),
    ).toBe(false);
  });

  it("focuses share allocations onto one participant while zeroing the rest", async () => {
    const record = createRecord();
    const { storeModule } = await loadStore({
      listRecords: [record],
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    await storeModule.useSplitStore
      .getState()
      .focusOnlyParticipant("item-shares", "ana");
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items[1]
        .allocations,
    ).toEqual([
      expect.objectContaining({ participantId: "ana", shares: "1" }),
      expect.objectContaining({ participantId: "bruno", shares: "0" }),
    ]);
  });

  it("returns null safely when preview helpers receive no record", async () => {
    const { storeModule } = await loadStore();

    expect(storeModule.getSettlementPreview(null)).toBeNull();
    expect(storeModule.getClipboardSummaryPreview(null)).toBeNull();
    expect(storeModule.getPdfExportPreview(null)).toBeNull();
  });

  it("ignores active-record mutations when no record is selected", async () => {
    const { storeModule, storageMocks } = await loadStore();

    storeModule.useSplitStore.setState({
      ready: true,
      records: [],
      activeRecordId: null,
    });

    await storeModule.useSplitStore.getState().setStep(2);
    expect(storageMocks.saveRecord).not.toHaveBeenCalled();
  });

  it("builds previews for a real record", async () => {
    const record = createRecord();
    const { storeModule, domainMocks } = await loadStore();

    expect(storeModule.getSettlementPreview(record)).toEqual(
      expect.objectContaining({
        ok: true,
      }),
    );
    expect(storeModule.getClipboardSummaryPreview(record)).toBe(
      "summary output",
    );
    expect(storeModule.getPdfExportPreview(record)).toEqual({
      fileName: "split-bill-2026-04-04.pdf",
    });
    expect(domainMocks.buildClipboardSummary).toHaveBeenCalled();
    expect(domainMocks.buildPdfExportData).toHaveBeenCalled();
  });

  it("keeps existing items when a replace import parses zero rows", async () => {
    const record = createRecord();
    const { storeModule } = await loadStore({
      listRecords: [record],
      parseResult: {
        items: [],
        warnings: [{ code: "no-items-detected", message: "No items." }],
      },
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    const result = await storeModule.useSplitStore
      .getState()
      .importPastedList("totals only", "replace");
    expect(result.importedCount).toBe(0);
    expect(result.skippedDuplicateCount).toBe(0);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items,
    ).toEqual(record.values.items);
  });

  it("replaces with an empty item list when valid replace imports cancel to zero", async () => {
    const record = createRecord();
    const { storeModule } = await loadStore({
      listRecords: [record],
      parseResult: {
        items: [
          { name: "Milk", price: "3.50" },
          { name: "milk", price: "-3.50" },
        ],
        warnings: [],
      },
    });

    storeModule.useSplitStore.setState({
      ready: true,
      records: [record],
      activeRecordId: record.id,
    });

    const result = await storeModule.useSplitStore
      .getState()
      .importPastedList("Milk 3.50\nmilk -3.50", "replace");

    expect(result.warningCodes).toEqual([]);
    expect(result.skippedDuplicateCount).toBe(0);
    expect(
      storeModule.useSplitStore.getState().getActiveRecord()?.values.items,
    ).toEqual([]);
  });
});
