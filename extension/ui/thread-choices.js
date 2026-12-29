// One setting per vault, shared by its tabs. Only explicit clicks change it.
export async function threadPreferences(location, codec) {
  const key = 'memogochi.editor.' + location + '.threads';
  function read() {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function choices(entries) {
    return new Map(Array.isArray(entries) ? entries.filter(pair =>
      Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'boolean') : []);
  }
  async function decrypt() {
    const record = read();
    return choices(record && await codec.decode(record));
  }
  const values = codec.salt ? await decrypt() : choices(read());
  return {
    values,
    async save(id, open) {
      // Merge the latest choices so editing another memo in a second tab is safe.
      if (!codec.salt) {
        localStorage.setItem(key, JSON.stringify([...choices(read()).set(id, open)]));
        return;
      }
      await navigator.locks.request(key, async () => {
        const latest = await decrypt();
        const record = await codec.encode([...latest.set(id, open)]);
        localStorage.setItem(key, JSON.stringify(record));
      });
    }
  };
}
