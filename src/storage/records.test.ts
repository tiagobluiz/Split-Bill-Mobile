describe("records storage", () => {
  async function loadModule(options?: {
    rows?: any[];
    row?: any | null;
    people?: any[];
  }) {
    jest.resetModules();

    const database = {
      execAsync: jest.fn(async () => undefined),
      getAllAsync: jest.fn(async (sql: string) => sql.includes("FROM people") ? [{ id: "owner", name: "You", isOwner: 1, setupCompleted: 0, createdAt: "now", updatedAt: "now" }, ...options?.people ?? []] : sql.includes("FROM split_person_memberships") ? [] : options?.rows ?? []),
      getFirstAsync: jest.fn(async (sql: string) => sql.includes("FROM split_records") ? options?.row ?? null : null),
      runAsync: jest.fn(async (..._args: any[]) => undefined),
      closeAsync: jest.fn(async () => undefined),
      withExclusiveTransactionAsync: jest.fn(async (operation: any): Promise<any> => operation(database)),
    };

    const openDatabaseAsync = jest.fn(async () => database);

    jest.doMock("../lib/device", () => ({ getDeviceLocale: () => "en-US" }));
    jest.doMock("expo-sqlite", () => ({
      openDatabaseAsync,
    }));
    jest.doMock("expo-modules-core", () => ({ ...jest.requireActual("expo-modules-core"), uuid: { v4: () => require("node:crypto").randomUUID() } }));

    let recordsModule: typeof import("./records");
    jest.isolateModules(() => {
      recordsModule = require("./records");
    });

    return {
      database,
      openDatabaseAsync,
      recordsModule: recordsModule!,
    };
  }

  it("keeps the record when the persisted payload cannot be read before deletion", async () => {
    const { database, recordsModule } = await loadModule();
    database.getFirstAsync.mockRejectedValueOnce(new Error("read failed"));
    await expect(recordsModule.deleteRecord("draft-1")).rejects.toThrow("read failed");
    expect(database.runAsync).not.toHaveBeenCalledWith(
      expect.stringContaining("DELETE FROM split_records"), expect.anything(),
    );
    expect(database.execAsync).toHaveBeenCalledWith("ROLLBACK");
  });

  it("initializes, lists, loads, saves, and deletes records through one cached database connection", async () => {
    const row = {
      id: "draft-1",
      status: "completed",
      step: 5,
      payload: JSON.stringify({
        splitName: "",
        currency: "EUR",
        payerParticipantId: "ana",
        participants: [{ id: "ana", name: "Ana" }],
        items: [],
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: "2026-04-04T10:00:00.000Z",
    };

    const { database, openDatabaseAsync, recordsModule } = await loadModule({
      rows: [row],
      row,
    });

    await recordsModule.initializeRecordsStorage();
    const listed = await recordsModule.listRecords();
    const loaded = await recordsModule.getRecordById("draft-1");

    await recordsModule.saveRecord({
      id: "draft-2",
      status: "draft",
      step: 2,
      settlementState: {
        settledParticipantIds: [],
      },
        values: {
          splitName: "",
          currency: "USD",
        payerParticipantId: "payer",
        participants: [{ id: "payer", name: "Payer" }],
        items: [],
      },
      createdAt: "2026-04-04T11:00:00.000Z",
      updatedAt: "2026-04-04T11:00:00.000Z",
      completedAt: null,
    });
    await recordsModule.deleteRecord("draft-2");

    expect(openDatabaseAsync).toHaveBeenCalledTimes(3);
    expect(openDatabaseAsync).toHaveBeenCalledWith("split-bill-mobile.db", {
      enableChangeListener: false,
      finalizeUnusedStatementsBeforeClosing: true,
      libSQLOptions: undefined,
      useNewConnection: false,
    });
    expect(database.execAsync).toHaveBeenCalledWith(expect.stringContaining("CREATE TABLE IF NOT EXISTS split_records"));
    expect(database.getAllAsync).toHaveBeenCalledWith(
      "SELECT id, status, step, payload, created_at, updated_at, completed_at FROM split_records"
    );
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      "SELECT id, status, step, payload, created_at, updated_at, completed_at FROM split_records WHERE id = ?",
      ["draft-1"]
    );
    expect(listed).toMatchObject([
      {
        id: "draft-1",
        status: "completed",
        step: 5,
        values: {
          splitName: "",
          currency: "EUR",
          payerParticipantId: "ana",
          participants: [{ id: "ana", name: "Ana" }],
          items: [],
        },
        settlementState: {
          settledParticipantIds: [],
        },
        reminderState: {
          participantDebtReminders: {},
        },
        createdAt: "2026-04-04T09:00:00.000Z",
        updatedAt: "2026-04-04T10:00:00.000Z",
        completedAt: "2026-04-04T10:00:00.000Z",
      },
    ]);
    expect(loaded).toEqual(listed[0]);
    const stored = database.runAsync.mock.calls.find((call: any[]) => call[0].includes("INSERT INTO split_records"))!;
    const personId = JSON.parse(stored[1][3]).values.participants[0].personId;
    expect(personId).toEqual(expect.any(String));
    expect(database.runAsync).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO split_records"),
      [
        "draft-2",
        "draft",
        2,
        JSON.stringify({
          values: {
            splitName: "",
            currency: "USD",
            payerParticipantId: "payer",
            participants: [{ id: "payer", name: "Payer", personId }],
            items: [],
          },
          settlementState: {
            settledParticipantIds: [],
          },
          reminderState: {
            participantDebtReminders: {},
          },
        }),
        "2026-04-04T11:00:00.000Z",
        "2026-04-04T11:00:00.000Z",
        null,
      ]
    );
    expect(database.runAsync).toHaveBeenCalledWith("DELETE FROM split_records WHERE id = ?", ["draft-2"]);
    expect(database.runAsync).toHaveBeenCalledWith("INSERT INTO split_person_memberships (split_id, participant_id, person_id) VALUES (?, ?, ?)", ["draft-2", "payer", personId]);
  });

  it("repairs duplicate item ids when loading a saved record", async () => {
    const row = {
      id: "draft-duplicate-items",
      status: "draft",
      step: 2,
      payload: JSON.stringify({
        splitName: "",
        currency: "EUR",
        payerParticipantId: "ana",
        participants: [{ id: "ana", name: "Ana" }],
        items: [
          { id: "same", name: "Milk", price: "1.00", splitMode: "even", allocations: [] },
          { id: "same", name: "Milk", price: "2.00", splitMode: "even", allocations: [] },
        ],
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: null,
    };
    const { recordsModule } = await loadModule({ row });
    const record = await recordsModule.getRecordById(row.id);
    const secondRead = await recordsModule.getRecordById(row.id);
    expect(record?.values.items.map((item) => item.id)[0]).toBe("same");
    expect(new Set(record?.values.items.map((item) => item.id)).size).toBe(2);
    expect(record?.values.items.map((item) => item.price)).toEqual(["1.00", "2.00"]);
    expect(secondRead?.values.items.map((item) => item.id)).toEqual(
      record?.values.items.map((item) => item.id),
    );
  });

  it("preserves existing directory people and preferences during record-only writes", async () => {
    const person = { id: "person-bruno", name: "Bruno", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" };
    const { database, recordsModule } = await loadModule({
      people: [person],
    });
    const record = {
      id: "draft-bruno", status: "draft", step: 1,
      values: { splitName: "", currency: "EUR", payerParticipantId: "bruno-local", participants: [{ id: "bruno-local", name: "Bruno", personId: person.id }], items: [] },
      settlementState: { settledParticipantIds: [] }, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", completedAt: null,
    };

    await recordsModule.saveRecord(record as any);

    expect(database.runAsync.mock.calls.some(([sql]) => /app_settings|INSERT INTO people/.test(sql))).toBe(false);
  });

  it("returns null when a requested record does not exist", async () => {
    const { recordsModule } = await loadModule({
      rows: [],
      row: null,
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.getRecordById("missing")).resolves.toBeNull();
  });

  it("defaults settlement state when saving a legacy-shaped record", async () => {
    const { database, recordsModule } = await loadModule();

    await recordsModule.initializeRecordsStorage();
    await recordsModule.saveRecord({
      id: "legacy-save",
      status: "draft",
      step: 1,
      values: {
        splitName: "",
        currency: "EUR",
        payerParticipantId: "",
        participants: [],
        items: [],
      },
      createdAt: "2026-04-04T12:00:00.000Z",
      updatedAt: "2026-04-04T12:00:00.000Z",
      completedAt: null,
    } as any);

    expect(database.runAsync).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO split_records"),
      expect.arrayContaining([
        "legacy-save",
        "draft",
        1,
        JSON.stringify({
          values: {
            splitName: "",
            currency: "EUR",
            payerParticipantId: "",
            participants: [],
            items: [],
          },
          settlementState: {
            settledParticipantIds: [],
          },
          reminderState: {
            participantDebtReminders: {},
          },
        }),
      ])
    );
  });

  it("filters legacy placeholder items when loading saved records", async () => {
    const row = {
      id: "draft-legacy",
      status: "draft",
      step: 3,
      payload: JSON.stringify({
        splitName: "",
        currency: "EUR",
        payerParticipantId: "ana",
        participants: [{ id: "ana", name: "Ana" }],
        items: [
          null,
          {
            id: "placeholder-1",
            name: "",
            price: "",
            category: "",
            splitMode: "even",
            allocations: [],
          },
          {
            id: "placeholder-2",
            name: "Item",
            price: "",
            category: "",
            splitMode: "even",
            allocations: [],
          },
          {
            id: "real-item",
            name: "Milk",
            price: "3.50",
            category: "Dairy",
            splitMode: "even",
            allocations: [],
          },
        ],
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: null,
    };

    const { recordsModule } = await loadModule({
      rows: [row],
      row,
    });

    await recordsModule.initializeRecordsStorage();

    await expect(recordsModule.listRecords()).resolves.toEqual([
      expect.objectContaining({
        id: "draft-legacy",
        values: expect.objectContaining({
          items: [
            expect.objectContaining({
              id: "real-item",
              name: "Milk",
            }),
          ],
        }),
        settlementState: {
          settledParticipantIds: [],
        },
      }),
    ]);
    await expect(recordsModule.getRecordById("draft-legacy")).resolves.toEqual(
      expect.objectContaining({
        values: expect.objectContaining({
          items: [
            expect.objectContaining({
              id: "real-item",
            }),
          ],
        }),
        settlementState: {
          settledParticipantIds: [],
        },
      })
    );
  });

  it("falls back to an empty items array when saved payload items are malformed", async () => {
    const row = {
      id: "draft-malformed-items",
      status: "draft",
      step: 2,
      payload: JSON.stringify({
        currency: "EUR",
        payerParticipantId: "",
        participants: [{ id: "ana", name: "Ana" }],
        items: null,
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: null,
    };

    const { recordsModule } = await loadModule({
      rows: [row],
      row,
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.listRecords()).resolves.toEqual([
      expect.objectContaining({
        id: "draft-malformed-items",
        values: expect.objectContaining({
          items: [],
        }),
        settlementState: {
          settledParticipantIds: [],
        },
      }),
    ]);
  });

  it("filters malformed placeholder fields that resolve through nullish item values", async () => {
    const row = {
      id: "draft-nullish-fields",
      status: "draft",
      step: 2,
      payload: JSON.stringify({
        currency: "EUR",
        payerParticipantId: "",
        participants: [{ id: "ana", name: "Ana" }],
        items: [
          {
            id: "placeholder-nullish",
            name: null,
            price: null,
            category: null,
            splitMode: "even",
            allocations: [],
          },
        ],
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: null,
    };

    const { recordsModule } = await loadModule({
      rows: [row],
      row,
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.getRecordById("draft-nullish-fields")).resolves.toEqual(
      expect.objectContaining({
        values: expect.objectContaining({
          items: [],
        }),
        settlementState: {
          settledParticipantIds: [],
        },
      })
    );
  });

  it("loads settlement state from the new wrapped payload shape", async () => {
    const row = {
      id: "draft-settlement",
      status: "draft",
      step: 4,
      payload: JSON.stringify({
        values: {
          splitName: "",
          currency: "EUR",
          payerParticipantId: "ana",
          participants: [{ id: "ana", name: "Ana" }, { id: "bruno", name: "Bruno" }],
          items: [],
        },
        settlementState: {
          settledParticipantIds: ["bruno"],
        },
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: null,
    };

    const { recordsModule } = await loadModule({
      rows: [row],
      row,
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.getRecordById("draft-settlement")).resolves.toEqual(
      expect.objectContaining({
        settlementState: {
          settledParticipantIds: ["bruno"],
        },
      })
    );
  });

  it("loads reminder state from the wrapped payload shape", async () => {
    const row = {
      id: "draft-reminders",
      status: "draft",
      step: 4,
      payload: JSON.stringify({
        values: {
          splitName: "",
          currency: "EUR",
          payerParticipantId: "ana",
          participants: [{ id: "ana", name: "Ana" }, { id: "bruno", name: "Bruno" }],
          items: [],
        },
        settlementState: {
          settledParticipantIds: [],
        },
        reminderState: {
          splitReminder: {
            scheduledForIso: "2099-01-01T10:00:00.000Z",
            notificationId: "split-reminder-id",
            createdAt: "2026-04-04T09:00:00.000Z",
            updatedAt: "2026-04-04T09:00:00.000Z",
          },
          participantDebtReminders: {
            bruno: {
              scheduledForIso: "2099-01-02T10:00:00.000Z",
              notificationId: "debt-reminder-id",
              createdAt: "2026-04-04T09:00:00.000Z",
              updatedAt: "2026-04-04T09:00:00.000Z",
            },
          },
        },
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: null,
    };

    const { recordsModule } = await loadModule({
      rows: [row],
      row,
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.getRecordById("draft-reminders")).resolves.toEqual(
      expect.objectContaining({
        reminderState: {
          splitReminder: expect.objectContaining({
            notificationId: "split-reminder-id",
          }),
          participantDebtReminders: {
            bruno: expect.objectContaining({
              notificationId: "debt-reminder-id",
            }),
          },
        },
      }),
    );
  });

  it("drops malformed reminder entries while keeping valid ones", async () => {
    const row = {
      id: "draft-reminders-malformed",
      status: "draft",
      step: 4,
      payload: JSON.stringify({
        values: {
          splitName: "",
          currency: "EUR",
          payerParticipantId: "ana",
          participants: [{ id: "ana", name: "Ana" }, { id: "bruno", name: "Bruno" }],
          items: [],
        },
        reminderState: {
          splitReminder: {
            scheduledForIso: "not-a-date",
            notificationId: "bad-id",
          },
          participantDebtReminders: {
            bruno: {
              scheduledForIso: "2099-01-02T10:00:00.000Z",
              notificationId: "good-debt-reminder",
              createdAt: "2026-04-04T09:00:00.000Z",
              updatedAt: "2026-04-04T09:00:00.000Z",
            },
            ana: {
              scheduledForIso: "2099-01-03T10:00:00.000Z",
              notificationId: "",
            },
          },
        },
      }),
      created_at: "2026-04-04T09:00:00.000Z",
      updated_at: "2026-04-04T10:00:00.000Z",
      completed_at: null,
    };

    const { recordsModule } = await loadModule({
      rows: [row],
      row,
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.getRecordById("draft-reminders-malformed")).resolves.toEqual(
      expect.objectContaining({
        reminderState: {
          participantDebtReminders: {
            bruno: expect.objectContaining({
              notificationId: "good-debt-reminder",
            }),
          },
        },
      }),
    );
  });

  it("reports malformed JSON rows without silently dropping split history", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const { recordsModule } = await loadModule({
      rows: [
        {
          id: "broken",
          status: "draft",
          step: 1,
          payload: "{not-json",
          created_at: "2026-04-04T09:00:00.000Z",
          updated_at: "2026-04-04T10:00:00.000Z",
          completed_at: null,
        },
      ],
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.listRecords()).rejects.toThrow("Invalid split record payload (broken)");
  });

  it("reports a malformed single-record payload", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const { recordsModule } = await loadModule({
      row: {
        id: "broken-one",
        status: "draft",
        step: 1,
        payload: "{broken",
        created_at: "2026-04-04T09:00:00.000Z",
        updated_at: "2026-04-04T10:00:00.000Z",
        completed_at: null,
      },
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.getRecordById("broken-one")).rejects.toThrow("Invalid split record payload (broken-one)");
  });

  it("logs safe row metadata when a parsed record cannot be mapped", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const { recordsModule } = await loadModule({
      rows: [
        {
          id: "broken-mapping",
          status: "draft",
          step: 1,
          payload: JSON.stringify({
            values: null,
          }),
          created_at: "2026-04-04T09:00:00.000Z",
          updated_at: "2026-04-04T10:00:00.000Z",
          completed_at: null,
        },
      ],
    });

    await recordsModule.initializeRecordsStorage();
    await expect(recordsModule.listRecords()).rejects.toThrow();
    expect(errorSpy).toHaveBeenCalledWith(
      "[Split Bill storage] failed to map split record",
      JSON.stringify({
        id: "broken-mapping",
        status: "draft",
        step: 1,
        createdAt: "2026-04-04T09:00:00.000Z",
        updatedAt: "2026-04-04T10:00:00.000Z",
        payloadShape: "values",
        payloadLength: JSON.stringify({ values: null }).length,
      }),
      expect.any(TypeError),
    );
  });

  it("retries opening the records database after an earlier open failure", async () => {
    jest.resetModules();
    const database = {
      execAsync: jest.fn(async () => undefined),
      getAllAsync: jest.fn(async () => []),
      getFirstAsync: jest.fn(async () => null),
      runAsync: jest.fn(async () => undefined),
    };
    const openDatabaseAsync = jest
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(database);

    jest.doMock("expo-sqlite", () => ({
      openDatabaseAsync,
    }));

    let recordsModule: typeof import("./records");
    jest.isolateModules(() => {
      recordsModule = require("./records");
    });

    await expect(recordsModule!.initializeRecordsStorage()).rejects.toThrow("boom");
    await expect(recordsModule!.initializeRecordsStorage()).resolves.toBeUndefined();
    expect(openDatabaseAsync).toHaveBeenCalledTimes(2);
  });
});
