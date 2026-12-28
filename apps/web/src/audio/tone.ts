/** Minimal 16-bit mono PCM WAV data URI generator (a sine beep). */

export function wavTone(
  freq: number,
  seconds: number,
  sampleRate = 22050,
): string {
  const n = Math.floor(sampleRate * seconds);
  const data = new Uint8Array(44 + n * 2);
  const view = new DataView(data.buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++)
      view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, n * 2, true);

  for (let i = 0; i < n; i++) {
    const envelope = Math.min(1, i / 400) * Math.min(1, (n - i) / 2000);
    const sample = Math.sin((2 * Math.PI * freq * i) / sampleRate) * envelope;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  let binary = "";
  for (let i = 0; i < data.length; i += 8192) {
    binary += String.fromCharCode(...data.subarray(i, i + 8192));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}
