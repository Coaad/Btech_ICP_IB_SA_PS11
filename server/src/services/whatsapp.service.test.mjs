import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  initialize: vi.fn(),
  destroy: vi.fn(),
  Client: vi.fn(),
  toDataURL: vi.fn(),
}));

vi.mock("whatsapp-web.js", () => ({
  default: {
    Client: mocks.Client,
    LocalAuth: class {},
  },
}));
vi.mock("qrcode", () => ({ default: { toDataURL: mocks.toDataURL } }));
vi.mock("../models/Owner.js", () => ({ default: { findById: mocks.findById } }));

import { connectWhatsapp, disconnectWhatsapp, normalizeWhatsappNumber } from "./whatsapp.service.js";

describe("normalizeWhatsappNumber", () => {
  it("normalizes international numbers to digits for allowlist matching", () => {
    expect(normalizeWhatsappNumber("+1 (415) 555-2671")).toBe("14155552671");
    expect(normalizeWhatsappNumber("919876543210@c.us")).toBe("919876543210");
  });

  it("returns an empty string when the input contains no number", () => {
    expect(normalizeWhatsappNumber("unknown")).toBe("");
  });
});

describe("connectWhatsapp", () => {
  const originalChromePath = process.env.CHROME_EXECUTABLE_PATH;

  afterEach(async () => {
    await disconnectWhatsapp("owner-1");
    if (originalChromePath === undefined) delete process.env.CHROME_EXECUTABLE_PATH;
    else process.env.CHROME_EXECUTABLE_PATH = originalChromePath;
    vi.clearAllMocks();
  });

  it("coalesces concurrent connection starts for the same owner", async () => {
    let resolveOwner;
    const ownerLookup = new Promise((resolve) => {
      resolveOwner = resolve;
    });
    const select = vi.fn().mockReturnValue(ownerLookup);
    mocks.findById.mockReturnValue({ select });
    mocks.initialize.mockResolvedValue(undefined);
    mocks.destroy.mockResolvedValue(undefined);
    mocks.Client.mockImplementation(function () {
      return {
        on: vi.fn().mockReturnThis(),
        initialize: mocks.initialize,
        destroy: mocks.destroy,
      };
    });
    process.env.CHROME_EXECUTABLE_PATH = process.execPath;

    const firstStart = connectWhatsapp("owner-1");
    const secondStart = connectWhatsapp("owner-1");
    await Promise.resolve();

    expect(mocks.findById).toHaveBeenCalledTimes(1);
    await expect(connectWhatsapp("owner-2")).rejects.toMatchObject({
      statusCode: 409,
      code: "WHATSAPP_IN_USE",
    });

    resolveOwner({ whitelist: [{ number: "919876543210" }] });
    const statuses = await Promise.all([firstStart, secondStart]);

    expect(statuses.map((status) => status.status)).toEqual(["CONNECTING", "CONNECTING"]);
    expect(mocks.Client).toHaveBeenCalledTimes(1);
    expect(mocks.initialize).toHaveBeenCalledTimes(1);
  });
});
