import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../api/router";

export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type MaskedAccount = RouterOutputs["fbmam"]["listAccounts"]["rows"][number];
export type DeviceRow = RouterOutputs["fbmam"]["listDevices"][number];
export type JobRow = RouterOutputs["fbmam"]["listJobs"][number];
export type MediaFolderRow = RouterOutputs["fbmam"]["listMediaFolders"][number];
export type BatchTotpEntry = { code: string; remainingSec: number; valid: boolean; receivedAt: number };
