import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";

import { identityName } from "../../storage/personIdentity";
import { DEFAULT_SPLIT_TAGS, normalizeTags } from "./tags";

const VERSION = 1;
export const MAX_BACKUP_BYTES = 128_000_000;
const manifestName = "manifest.json";
const dataName = "data.json";
const photoName = /^photos\/[1-9][0-9]*\.(jpg|png|webp|gif|heic|avif)$/;
const id = z.string().regex(/^[A-Za-z0-9_-]+$/);
const time = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const text = z.string();
const color = z.custom<"orange" | "mint" | "clay" | "gray" | `#${string}`>(
  (value) =>
    typeof value === "string" &&
    /^(orange|mint|clay|gray|#[\da-f]{6})$/i.test(value),
);
const icon = z.union([
  z.enum([
    "utensils",
    "cart",
    "cup",
    "plane",
    "home",
    "receipt",
    "heart",
    "briefcase",
  ]),
  z.custom<`custom:${string}`>(
    (value) =>
      typeof value === "string" &&
      value.startsWith("custom:") &&
      value.length > 7,
  ),
]);
const directoryEntry = z.object({
  id,
  name: text.refine((value) => Boolean(value.trim())),
  photoUri: z.string().regex(photoName).nullish(),
  color: color.optional(),
  createdAt: time,
  updatedAt: time,
});
const exchangeRate = z.object({
  sourceCurrency: text,
  targetCurrency: text,
  rate: z.number().positive(),
  rateSource: z.enum(["auto", "manual", "fallback"]).optional(),
  rateUpdatedAt: text.optional(),
});
const reminder = z.object({
  scheduledForIso: time,
  createdAt: time,
  updatedAt: time,
});
const allocation = z.object({
  participantId: id,
  evenIncluded: z.boolean(),
  shares: text,
  percent: text,
  percentLocked: z.boolean().optional(),
});
const item = z.object({
  id,
  name: text,
  price: text,
  quantity: z.number().optional(),
  category: text.optional(),
  discount: z
    .object({ type: z.enum(["percent", "fixed"]), value: text })
    .nullish(),
  splitMode: z.enum(["even", "shares", "percent"]),
  allocations: z.array(allocation),
});
const record = z.object({
  id,
  status: z.enum(["draft", "completed"]),
  step: z.number().int().nonnegative(),
  createdAt: time,
  updatedAt: time,
  completedAt: time.nullish(),
  values: z.object({
    splitName: text.optional(),
    splitDate: text.optional(),
    invoicePhotoUri: z.string().regex(photoName).nullish(),
    invoicePhotoName: text.nullish(),
    invoicePhotoSize: z.number().int().nonnegative().nullish(),
    tagIds: z.array(text).optional(),
    currency: text,
    exchangeRate: exchangeRate.optional(),
    exchangeRatesByPair: z.record(text, exchangeRate).optional(),
    participants: z.array(z.object({ id, name: text, personId: id })),
    payerParticipantId: z.union([id, z.literal("")]),
    items: z.array(item),
  }),
  settlementState: z.object({ settledParticipantIds: z.array(id) }),
  reminders: z.object({
    splitReminder: reminder.optional(),
    participantDebtReminders: z.record(id, reminder),
  }),
});

const backupData = z.object({
  ownerPersonId: id,
  profileSetupCompleted: z.boolean(),
  people: z.array(directoryEntry.extend({ archivedAt: time.nullish() })),
  participantGroups: z.array(
    directoryEntry.extend({
      description: text.optional(),
      icon: icon.nullish(),
      memberPersonIds: z.array(id),
      usageCount: z.number().int().nonnegative(),
    }),
  ),
  records: z.array(record),
  settings: z.object({
    balanceFeatureEnabled: z.boolean(),
    defaultCurrency: text,
    language: z.enum(["en", "pt"]),
    splitListAmountDisplay: z.enum([
      "remaining",
      "total",
      "userPaid",
      "totalAndRemaining",
    ]),
    tags: z
      .array(
        z.object({
          id: text,
          label: text,
          icon: icon.nullable(),
          color,
          builtIn: z.boolean().optional(),
        }),
      )
      .optional(),
    customCurrencies: z.array(
      z.object({ code: text, name: text, symbol: text }),
    ),
  }),
});

const fileInfo = z.object({
  path: text,
  bytes: z.number().int().positive(),
  crc: z.number().int().min(0).max(0xffffffff),
});
const header = z.object({
  format: z.literal("split-bill-backup"),
  version: z.number().int(),
  createdAt: time,
  kind: z.enum(["manual", "automatic", "recovery"]),
  files: z.array(fileInfo),
});

export type BackupData = z.infer<typeof backupData>;
export type BackupKind = z.infer<typeof header>["kind"];
export type ParsedBackup = {
  data: BackupData;
  photos: Map<string, Uint8Array>;
  createdAt: string;
  kind: BackupKind;
};

export class BackupError extends Error {
  constructor(
    readonly code:
      | "invalid"
      | "version"
      | "missingPhoto"
      | "tooLarge"
      | "recovery"
      | "sharing"
      | "passphraseRequired"
      | "weakPassphrase"
      | "unlockFailed"
      | "damaged",
    options?: ErrorOptions,
  ) {
    super(code, options);
  }
}

function unique(values: string[]) {
  const set = new Set(values);
  if (set.size !== values.length) throw new BackupError("invalid");
  return set;
}

function validateData(raw: unknown, photos: Map<string, Uint8Array>) {
  const data = backupData.parse(raw);
  const people = unique(data.people.map(({ id }) => id));
  const owner = data.people.find(({ id }) => id === data.ownerPersonId);
  if (!owner || owner.archivedAt) throw new BackupError("invalid");
  unique(data.people.map(({ name }) => identityName(name)));
  unique(data.participantGroups.map(({ name }) => name.trim().toLowerCase()));
  unique(data.participantGroups.map(({ id }) => id));
  unique(data.records.map(({ id }) => id));
  // Match Settings' fallback only when the catalog is omitted.
  const tags = data.settings.tags ?? DEFAULT_SPLIT_TAGS;
  const tagIds = unique(tags.map(({ id }) => id));
  const normalized = normalizeTags(tags);
  if (normalized.length !== tags.length || normalized.some(({ id }, index) => id !== tags[index].id))
    throw new BackupError("invalid");

  for (const group of data.participantGroups) {
    if (![...unique(group.memberPersonIds)].every((id) => people.has(id)))
      throw new BackupError("invalid");
  }
  for (const split of data.records) {
    for (const id of unique(split.values.tagIds ?? [])) {
      if (!tagIds.has(id)) throw new BackupError("invalid");
    }
    const participants = unique(split.values.participants.map(({ id }) => id));
    if (
      ![
        ...unique(split.values.participants.map(({ personId }) => personId)),
      ].every((id) => people.has(id))
    ) {
      throw new BackupError("invalid");
    }
    unique(split.values.items.map(({ id }) => id));
    const references = [
      split.values.payerParticipantId,
      ...split.settlementState.settledParticipantIds,
      ...Object.keys(split.reminders.participantDebtReminders),
      ...split.values.items.flatMap(({ allocations }) => [
        ...unique(allocations.map(({ participantId }) => participantId)),
      ]),
    ];
    if (references.some((id) => id && !participants.has(id)))
      throw new BackupError("invalid");
  }

  const photoReferences = [
    ...data.people.map(({ photoUri }) => photoUri),
    ...data.participantGroups.map(({ photoUri }) => photoUri),
    ...data.records.map(({ values }) => values.invoicePhotoUri),
  ];
  const referenced = new Set(photoReferences.filter(Boolean));
  if (photos.size !== referenced.size) throw new BackupError("invalid");
  for (const [name, bytes] of photos) {
    const extension = photoExtension(bytes);
    if (!extension || !photoName.test(name) || !referenced.has(name) ||
        !name.endsWith(`.${extension}`) || !completePhoto(bytes, extension))
      throw new BackupError("invalid");
  }
  return data;
}

export function photoExtension(bytes: Uint8Array) {
  const matches = (offset: number, signature: number[]) =>
    signature.every((value, index) => bytes[offset + index] === value);
  const tag = (offset: number, length: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (matches(0, [0xff, 0xd8, 0xff])) return "jpg";
  if (matches(0, [137, 80, 78, 71, 13, 10, 26, 10])) return "png";
  if (tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP") return "webp";
  if (["GIF87a", "GIF89a"].includes(tag(0, 6))) return "gif";
  if (tag(4, 4) === "ftyp") {
    const brands = tag(8, 24);
    if (/avif|avis/.test(brands)) return "avif";
    if (/heic|heix|hevc|heim|mif1|msf1/.test(brands)) return "heic";
  }
  return null;
}

// JPEG ends at the outer EOI, even if the camera appended other data.
// Skip length-delimited metadata (which can contain a complete thumbnail).
function hasJpegEnd(bytes: Uint8Array) {
  let offset = 2; // The signature check already consumed SOI.
  let inScan = false;
  let sawScan = false;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      if (!inScan) return false;
      offset++;
      continue;
    }
    while (bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return false;
    const marker = bytes[offset++];
    if (marker === 0xd9) return sawScan;
    if (marker === 0xd8) return false;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      // Stuffed FF bytes and restart markers are part of the current scan.
      if (!inScan) return false;
      continue;
    }
    if (marker === 0x01) continue; // Standalone TEM marker.
    if (offset + 2 > bytes.length) return false;
    const length = bytes[offset] * 256 + bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) return false;
    offset += length;
    // DNL can occur inside scan data. Progressive images can have many scans.
    if (marker !== 0xdc) inScan = marker === 0xda;
    if (inScan) sawScan = true;
  }
  return false;
}

// Some mobile decoders tolerate a truncated image and display only part of it.
function completePhoto(bytes: Uint8Array, extension: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = bytes.length - 1;
  switch (extension) {
    case "jpg":
      return hasJpegEnd(bytes);
    case "gif":
      return bytes.length > 13 && bytes[end] === 0x3b;
    case "webp":
      return bytes.length >= 20 && view.getUint32(4, true) === bytes.length - 8;
    case "png": {
      let hasPixels = false;
      for (let offset = 8; offset + 12 <= bytes.length; ) {
        const length = view.getUint32(offset);
        const next = offset + length + 12;
        if (next > bytes.length) return false;
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        if (offset === 8 && (type !== "IHDR" || length !== 13)) return false;
        if (checksum(bytes.subarray(offset + 4, next - 4)) !== view.getUint32(next - 4)) return false;
        if (type === "IDAT" && length) hasPixels = true;
        if (type === "IEND") return hasPixels && !length && next === bytes.length;
        offset = next;
      }
      return false;
    }
    default:
      // HEIC and AVIF require more than the file-type box.
      return bytes.length >= 24 && view.getUint32(0) >= 16 && view.getUint32(0) <= bytes.length - 8;
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++)
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

export function encodeBackup(
  backup: Omit<ParsedBackup, "data"> & { data: unknown },
) {
  const data = validateData(backup.data, backup.photos);
  const entries = [
    [dataName, strToU8(JSON.stringify(data))] as const,
    ...backup.photos,
  ];
  const files = entries.map(([path, bytes]) => ({
    path,
    bytes: bytes.length,
    crc: checksum(bytes),
  }));
  const manifest = strToU8(
    JSON.stringify(
      header.parse({
        format: "split-bill-backup",
        version: VERSION,
        createdAt: backup.createdAt,
        kind: backup.kind,
        files,
      }),
    ),
  );
  if (
    files.reduce((size, file) => size + file.bytes, manifest.length) >
    MAX_BACKUP_BYTES
  )
    throw new BackupError("tooLarge");
  const bytes = zipSync(
    Object.fromEntries([[manifestName, manifest], ...entries]),
    { level: 0 },
  );
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
  return bytes;
}

export function decodeBackup(bytes: Uint8Array): ParsedBackup {
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
  try {
    const names = new Set<string>();
    let total = 0;
    const files = unzipSync(bytes, {
      filter: ({ name, originalSize, size, compression }) => {
        if (
          names.has(name) ||
          (name !== manifestName && name !== dataName && !photoName.test(name))
        ) {
          throw new BackupError("invalid");
        }
        if (compression !== 0 || size !== originalSize)
          throw new BackupError("invalid");
        names.add(name);
        total += originalSize;
        if (total > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
        return true;
      },
    });
    if (!files[manifestName] || !files[dataName])
      throw new BackupError("invalid");
    const raw = JSON.parse(strFromU8(files[manifestName]));
    if (raw?.format === "split-bill-backup" && raw.version > VERSION)
      throw new BackupError("version");
    const manifest = header.parse(raw);
    if (
      manifest.version !== VERSION ||
      manifest.files.length !== names.size - 1
    )
      throw new BackupError("invalid");
    unique(manifest.files.map(({ path }) => path));
    for (const { path, bytes, crc } of manifest.files) {
      if (
        path === manifestName ||
        !names.has(path) ||
        files[path].length !== bytes ||
        checksum(files[path]) !== crc
      ) {
        throw new BackupError("invalid");
      }
    }
    const photos = new Map(
      Object.entries(files).filter(([name]) => photoName.test(name)),
    );
    return {
      data: validateData(JSON.parse(strFromU8(files[dataName])), photos),
      photos,
      createdAt: manifest.createdAt,
      kind: manifest.kind,
    };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError("invalid", { cause: error });
  }
}
