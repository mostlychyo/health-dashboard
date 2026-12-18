/* Parses dropped files off the main thread. Files are read locally; nothing is uploaded. */
importScripts('../vendor/fflate.min.js', 'parser.js');

self.onmessage = async (e) => {
  const { id, file } = e.data;
  try {
    const result = await self.HealthParser.parseZip(file, self.fflate, (p) => self.postMessage({ id, type: 'progress', value: p }));
    self.postMessage({ id, type: 'done', result });
  } catch (err) {
    self.postMessage({ id, type: 'error', message: String(err && err.message ? err.message : err) });
  }
};
