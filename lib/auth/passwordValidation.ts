export const PASSWORDS_MISMATCH_MESSAGE = 'Пароли не совпадают. Проверьте оба поля.';

// Пароли сравниваем посимвольно, без trim: пробелы по краям — часть пароля.
export function passwordsMatch(password: string, confirmation: string): boolean {
  return password.length > 0 && password === confirmation;
}
