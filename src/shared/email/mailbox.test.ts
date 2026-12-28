import { beforeEach, expect, test, vi } from "vitest";
import { createImapMailbox, MailboxError } from "./mailbox.js";

// Клієнт imapflow без мережі: записує, про що його просить адаптер
const client = vi.hoisted(() => ({
	options: undefined as unknown,
	on: vi.fn(),
	connect: vi.fn(),
	mailboxOpen: vi.fn(),
	fetchAll: vi.fn(),
	fetchOne: vi.fn(),
	logout: vi.fn(),
	close: vi.fn(),
}));

vi.mock("imapflow", () => ({
	ImapFlow: class {
		constructor(options: unknown) {
			client.options = options;
			Object.assign(this, client);
		}
	},
}));

const mailbox = createImapMailbox({
	host: "imap.example.com",
	port: 993,
	user: "shop@example.com",
	password: "imap secret",
});
let controller: AbortController;

beforeEach(() => {
	vi.resetAllMocks();
	controller = new AbortController();
	client.connect.mockResolvedValue(undefined);
	client.logout.mockResolvedValue(undefined);
	client.mailboxOpen.mockResolvedValue({
		uidValidity: 4294967295n,
		uidNext: 8,
		exists: 3,
	});
});

const open = () => mailbox.open(controller.signal);

test("connects with TLS from the first byte, a checked certificate and no log", async () => {
	await open();

	expect(client.options).toMatchObject({
		host: "imap.example.com",
		port: 993,
		secure: true,
		tls: { rejectUnauthorized: true },
		auth: { user: "shop@example.com", pass: "imap secret" },
		logger: false,
	});
	// Подія error без обробника зупинила б процес
	expect(client.on).toHaveBeenCalledWith("error", expect.any(Function));
});

test("opens INBOX read-only and reports its state", async () => {
	const { uidValidity, lastUid } = await open();

	expect(client.mailboxOpen).toHaveBeenCalledWith("INBOX", { readOnly: true });
	expect({ uidValidity, lastUid }).toEqual({
		uidValidity: 4294967295,
		lastUid: 7,
	});
});

test.each([
	["an empty mailbox", { uidNext: 1, exists: 0 }, 0],
	["an empty mailbox without UIDNEXT", { exists: 0 }, 0],
	["a mailbox without UIDNEXT", { exists: 3 }, 41],
])("finds the last UID of %s", async (_name, state, expected) => {
	client.mailboxOpen.mockResolvedValue({ uidValidity: 1n, ...state });
	client.fetchOne.mockResolvedValue({ uid: 41 });

	expect((await open()).lastUid).toBe(expected);
});

test("reads the UID, INTERNALDATE and the chosen headers, but not the text", async () => {
	const receivedAt = new Date("2026-03-01T10:00:00Z");
	client.fetchAll.mockResolvedValue([
		{
			uid: 8,
			internalDate: receivedAt,
			envelope: { subject: "RESET", from: [{ address: "petro@example.com" }] },
			headers: Buffer.from(
				"Return-Path: <petro@example.com>\r\nContent-Type: multipart/report;\r\n\tboundary=x\r\nAuto-Submitted:\r\n auto-replied\r\n\r\n",
			),
		},
		// Пошкоджений лист не має зупинити читання решти
		{ uid: 9, internalDate: "not a date" },
	]);

	const emails = await (await open()).emailsFrom(8, ["return-path"]);

	expect(client.fetchAll).toHaveBeenCalledWith(
		"8:*",
		{
			uid: true,
			envelope: true,
			internalDate: true,
			headers: ["return-path"],
		},
		{ uid: true },
	);
	expect(emails).toEqual([
		{
			uid: 8,
			receivedAt,
			subject: "RESET",
			from: ["petro@example.com"],
			headers: [
				["return-path", "<petro@example.com>"],
				["content-type", "multipart/report;\tboundary=x"],
				["auto-submitted", "auto-replied"],
			],
		},
		{ uid: 9, receivedAt: undefined, subject: "", from: [], headers: [] },
	]);
});

test("closes the connection, also when the server refuses to say goodbye", async () => {
	client.logout.mockRejectedValue(new Error("Connection lost"));

	await (await open()).close();

	expect(client.close).toHaveBeenCalled();
});

test("a stop breaks the connection that is in use", async () => {
	await open();
	expect(client.close).not.toHaveBeenCalled();

	controller.abort();

	expect(client.close).toHaveBeenCalled();
	await expect(open()).rejects.toThrow();
});

test("an error keeps only its category and closes the connection", async () => {
	client.connect.mockRejectedValue(
		Object.assign(new Error("shop@example.com is locked"), {
			authenticationFailed: true,
			response: "NO shop@example.com is locked",
		}),
	);
	const error = await open().catch((reason: unknown) => reason);

	expect(error).toBeInstanceOf(MailboxError);
	expect(error).toMatchObject({ reason: "login failed" });
	expect(JSON.stringify([error, String(error)])).not.toContain("shop@");
	expect(client.close).toHaveBeenCalled();

	client.connect.mockResolvedValue(undefined);
	client.fetchAll.mockRejectedValue(
		Object.assign(new Error("Lost"), { code: "NoConnection" }),
	);
	await expect((await open()).emailsFrom(1, [])).rejects.toMatchObject({
		reason: "mailbox not available",
		code: "NoConnection",
	});
});
