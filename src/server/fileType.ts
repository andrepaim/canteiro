import { Refusal } from "./storage.ts";
export function fileType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  if (bytes.toString("ascii", 0, 4) === "OggS") return "audio/ogg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE") return "audio/wav";
  if (bytes.toString("ascii", 0, 3) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return "audio/mpeg";
  if (bytes.toString("ascii", 4, 8) === "ftyp") return "audio/mp4";
  if (bytes.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex"))) return "audio/webm";
  throw new Refusal("Use uma imagem JPEG, PNG ou WebP, um PDF ou um arquivo de áudio válido.");
}
