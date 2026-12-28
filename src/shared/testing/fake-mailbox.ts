import {
	type Mailbox,
	MailboxError,
	type ReceivedEmail,
} from "../email/mailbox.js";

interface StoredEmail extends Partial<Omit<ReceivedEmail, "from">> {
	from?: string | string[];
}

// Поштова скринька в пам'яті. Як і справжня, на запит "від UID до кінця" повертає
// останній лист, навіть якщо його UID менший
export function createFakeMailbox({
	host = "imap.example.com",
	user = "shop@example.com",
} = {}) {
	let emails: ReceivedEmail[] = [];
	let uidValidity = 1;
	let nextUid = 1;
	let failures: Error[] = [];
	let onRead: () => unknown = () => {};
	let openCount = 0;
	let mostOpen = 0;

	const mailbox: Mailbox = {
		host,
		user,
		open: async () => {
			const failure = failures.shift();
			if (failure) throw failure;
			openCount += 1;
			mostOpen = Math.max(mostOpen, openCount);
			return {
				uidValidity,
				lastUid: nextUid - 1,
				emailsFrom: async (uid) => {
					await onRead();
					const found = emails.filter((email) => email.uid >= uid);
					// Порядок відповіді IMAP не гарантує
					return found.length > 0 ? found.reverse() : emails.slice(-1);
				},
				close: async () => {
					openCount -= 1;
				},
			};
		},
	};

	return {
		mailbox,
		receive: ({ from = [], uid = nextUid, ...email }: StoredEmail) => {
			nextUid = uid + 1;
			emails.push({
				uid,
				receivedAt: new Date(),
				subject: "RESET",
				headers: [],
				from: [from].flat(),
				...email,
			});
		},
		// Сервер перебудував скриньку: нумерація листів починається знову
		renumber: () => {
			uidValidity += 1;
			nextUid = 1;
			emails = emails.map((email) => ({ ...email, uid: nextUid++ }));
		},
		failNextChecks: (count: number) => {
			failures = Array.from(
				{ length: count },
				() => new MailboxError("mailbox not available", "ECONNREFUSED"),
			);
		},
		whileReading: (action: () => unknown) => {
			onRead = action;
		},
		openCount: () => openCount,
		mostOpen: () => mostOpen,
	};
}

// Замість очікування в реальному часі: тест сам закінчує кожну паузу
export function createControlledPause() {
	const pauses: number[] = [];
	let endPause: (() => void) | undefined;
	let onPause = () => {};

	const paused = async () => {
		if (endPause) return;
		await new Promise<void>((resolve) => {
			onPause = resolve;
		});
	};

	return {
		pauses,
		pause: (ms: number, signal: AbortSignal) =>
			new Promise<void>((resolve) => {
				pauses.push(ms);
				endPause = resolve;
				if (signal.aborted) resolve();
				signal.addEventListener("abort", () => resolve(), { once: true });
				onPause();
			}),
		// Чекає кінця поточної перевірки
		paused,
		// Починає наступну перевірку і чекає її кінця
		next: async () => {
			await paused();
			const end = endPause;
			endPause = undefined;
			end?.();
			await paused();
		},
	};
}
