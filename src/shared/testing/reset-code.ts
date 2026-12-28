// Код скидання з тексту листа або повідомлення Telegram
export function readResetCode(text: string | undefined) {
	const code = text?.match(/reset code is (\S+)\. /)?.[1];
	if (!code) throw new Error("The message has no reset code");
	return code;
}
