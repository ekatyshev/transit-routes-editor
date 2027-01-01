/** What the editor keeps in the browser between visits. */
export const store = {
  // The prefix is from the first name of the editor. Changing it would lose what people have saved in their browsers.
  get<T>(k: string): T | null {
    try {
      return JSON.parse(localStorage.getItem('tre:' + k) ?? 'null');
    } catch {
      return null;
    }
  },
  set(k: string, v: unknown) {
    try {
      v === null ? localStorage.removeItem('tre:' + k) : localStorage.setItem('tre:' + k, JSON.stringify(v));
    } catch {
      /* storage is a convenience */
    }
  },
};
