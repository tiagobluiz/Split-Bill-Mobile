import { requireOptionalNativeModule } from "expo-modules-core";

type FolderModule = {
  choose(): Promise<string | null>;
  currentName(): Promise<string | null>;
  clear(): Promise<void>;
  list(): Promise<Array<{ name: string; size?: number | null; identity?: string | null; modifiedAt?: number | null }>>;
  save(name: string, sourceUri: string, limit: number): Promise<{
    identity?: string | null;
    modifiedAt?: number | null;
    size?: number | null;
  } | null>;
  copyToCache(
    name: string,
    destinationUri: string,
    limit: number,
  ): Promise<void>;
  delete(name: string, identity: string, modifiedAt: number, size: number): Promise<void>;
};

export const backupFolder =
  requireOptionalNativeModule<FolderModule>("BackupFolder");
