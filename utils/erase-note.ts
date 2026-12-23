// An erase of the kept data can fail or outlive the page. This note says that it
// is still owed, and nobody reads the data on the device while it exists
// (ADR-0024).

const STORAGE_KEY = 'vocabu-erase';

// Storage can be blocked. The page then remembers the note itself.
let isStorageBlocked = false;
let remembered: string | null = null;

const readEraseNote = (): string | null => {
  if (isStorageBlocked) return remembered;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // Blocked storage: the page remembers for itself.
    return remembered;
  }
};

export const isEraseOwed = () => readEraseNote() !== null;

export const oweErase = (): string => {
  const note = crypto.randomUUID();
  remembered = note;
  try {
    localStorage.setItem(STORAGE_KEY, note);
  } catch {
    // `remembered` answers from now on.
    isStorageBlocked = true;
  }
  return note;
};

// Another tab can owe a newer erase by now.
export const settleErase = (note: string) => {
  if (readEraseNote() !== note) return;
  remembered = null;
  if (!isStorageBlocked) localStorage.removeItem(STORAGE_KEY);
};
