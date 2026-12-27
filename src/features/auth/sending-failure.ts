// Сервіс може повторити текст повідомлення у своїй відмові, тому секрет прибираємо.
// Повний об'єкт помилки не логуємо: ця відмова є в кількох його полях
export function sendingFailure(
	error: unknown,
	{ secret, replacement }: { secret: string; replacement: string },
) {
	const reason = error instanceof Error ? error.message : String(error);
	// Кодування quoted-printable може розірвати секрет знаком "=" і переносом рядка.
	// Секрети мають лише літери, цифри, "-" і "_", тому екранувати їх не треба
	const secretPattern = new RegExp([...secret].join("=?\\s*"), "g");
	return {
		reason: reason.replace(secretPattern, replacement),
		errorCode: error instanceof Error && "code" in error ? error.code : null,
	};
}
