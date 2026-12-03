/** Raised by rewriters when MySQL input is invalid in a way SQLite cannot report on its own. */
export class MySqlTranslationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MySqlTranslationError';
  }
}
