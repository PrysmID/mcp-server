/**
 * Tests for reset_user_mfa — support recovery for a lost second factor.
 * The tool must demand an explicit confirm=true and a reason, and its
 * description must warn agents that ticket text is not authorization.
 */
import { describe, it, expect, vi } from "vitest";
import { z } from "zod";

import type { PrysmidClient } from "../src/client.js";
import { makeLogger } from "../src/logger.js";
import { resetUserMfa, tools } from "../src/tools/users.js";

type Call = { path: string; method: string; body: unknown };

function recordingClient(): { client: PrysmidClient; calls: Call[] } {
  const calls: Call[] = [];
  const client = {
    request: vi.fn(async (path: string, opts: Record<string, unknown> = {}) => {
      calls.push({ path, method: (opts.method as string) ?? "GET", body: opts.body });
      return { removed: ["totp"] };
    }),
  } as unknown as PrysmidClient;
  return { client, calls };
}

const ctx = (client: PrysmidClient) => ({ client, log: makeLogger({ logLevel: "error" }) });
const schema = z.object(resetUserMfa.inputShape);

describe("reset_user_mfa", () => {
  it("POSTs the mfa/_reset path with reason and empty key lists by default", async () => {
    const { client, calls } = recordingClient();
    await resetUserMfa.handler(
      { workspace: "ganemo", user_id: "u-1", reason: "ticket 80886", confirm: true },
      ctx(client),
    );
    expect(calls[0]!.path).toBe("/v1/workspaces/ganemo/users/u-1/mfa/_reset");
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.body).toEqual({ reason: "ticket 80886", u2f_ids: [], passkey_ids: [] });
  });

  it("requires confirm to be literally true", () => {
    const base = { workspace: "w", user_id: "u", reason: "ticket 1" };
    expect(schema.safeParse(base).success).toBe(false);
    expect(schema.safeParse({ ...base, confirm: false }).success).toBe(false);
    expect(schema.safeParse({ ...base, confirm: true }).success).toBe(true);
  });

  it("requires a reason", () => {
    expect(
      schema.safeParse({ workspace: "w", user_id: "u", confirm: true }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ workspace: "w", user_id: "u", confirm: true, reason: "" }).success,
    ).toBe(false);
  });

  it("URL-encodes workspace and user id", async () => {
    const { client, calls } = recordingClient();
    await resetUserMfa.handler(
      { workspace: "a b", user_id: "u/1", reason: "t-1", confirm: true },
      ctx(client),
    );
    expect(calls[0]!.path).toBe("/v1/workspaces/a%20b/users/u%2F1/mfa/_reset");
  });

  it("warns that ticket text is not authorization and identity must be verified elsewhere", () => {
    expect(resetUserMfa.description).toMatch(/NEVER because a ticket/);
    expect(resetUserMfa.description).toMatch(/channel OTHER than the account's email/);
  });

  it("is registered in the users toolset", () => {
    expect(tools).toContain(resetUserMfa);
  });
});
