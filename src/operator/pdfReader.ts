import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { ContractPage } from "./pdfTypes.ts";

export type PdfOptions = {
  pages?: number[];
  ocr?: boolean;
  manual?: boolean;
  signal?: AbortSignal;
  onProgress?: (page: number, total: number) => void;
};

// Mount only the reader, its runtime, fonts and language packs. No workspace,
// user profile, network, shell or credentials. PDF bytes travel on stdin.
function read(
  binary: "pdfinfo" | "pdftotext" | "pdftoppm" | "tesseract",
  args: string[],
  input: Buffer,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const mounts = [
    "/usr/lib",
    "/usr/lib64",
    "/etc/fonts",
    "/usr/share/fonts",
    "/usr/share/poppler",
    "/usr/share/tesseract-ocr",
  ];
  const sandbox = [
    "--unshare-all",
    "--unshare-user",
    "--disable-userns",
    "--die-with-parent",
    "--new-session",
    "--clearenv",
    "--setenv",
    "LC_ALL",
    "C",
    "--setenv",
    "OMP_THREAD_LIMIT",
    "1",
    ...mounts.flatMap((path) => ["--ro-bind-try", path, path]),
    "--symlink",
    "usr/lib",
    "/lib",
    "--symlink",
    "usr/lib64",
    "/lib64",
    "--dev",
    "/dev",
    "--size",
    "16777216",
    "--tmpfs",
    "/tmp",
    "--ro-bind",
    "/usr/bin/prlimit",
    "/prlimit",
    "--ro-bind",
    `/usr/bin/${binary}`,
    "/reader",
    "--",
    "/prlimit",
    "--as=536870912",
    "--cpu=8",
    "--core=0",
    "--fsize=16777216",
    "--",
    "/reader",
    ...args,
  ];
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      "/usr/bin/bwrap",
      sandbox,
      {
        env: {},
        encoding: "buffer",
        signal,
        timeout: 12000,
        killSignal: "SIGKILL",
        maxBuffer: binary === "pdftoppm" ? 6_000_000 : 64_000,
      },
      (error, out, err) => {
        if (signal.aborted) return reject(signal.reason);
        if (error || /Syntax Error|Syntax Warning/i.test(err.toString())) {
          const message = /password/i.test(err.toString())
            ? "PDF protegido. Use uma cópia sem senha."
            : binary === "tesseract"
              ? "OCR indisponível. Confira o Tesseract ou use o preenchimento manual."
              : "Não foi possível ler o PDF. Confira o arquivo, os limites e a instalação do Poppler e do Bubblewrap.";
          return reject(Error(message));
        }
        resolve(out);
      },
    );
    // Readers may exit early when the PDF is malformed. Report the reader's
    // diagnostic instead of letting the broken pipe interrupt the server.
    child.stdin?.on("error", () => {}).end(input);
  });
}

export async function readPdf(bytes: Buffer, opts: PdfOptions) {
  if (
    bytes.length > 12 * 1024 * 1024 ||
    !/^%PDF-\d\.\d/.test(bytes.toString("latin1", 0, 8)) ||
    !/%%EOF\s*$/.test(bytes.subarray(-1024).toString("latin1"))
  )
    throw Error("Escolha um PDF completo de até 12 MB.");
  const timeout = AbortSignal.timeout(90_000);
  const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
  const metadata = (await read("pdfinfo", ["-"], bytes, signal)).toString();
  const counts = [...metadata.matchAll(/^Pages:\s*(\d+)$/gm)];
  if (counts.length !== 1 || !/^Encrypted:\s*no$/m.test(metadata) || /^(Encrypted|JavaScript):\s*yes/m.test(metadata))
    throw Error("Use um PDF sem criptografia ou scripts.");
  const pageCount = Number(counts[0][1]);
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 250)
    throw Error("Envie um PDF com até 250 páginas.");
  const selection = opts.pages?.slice().sort((a, b) => a - b) ?? Array.from({ length: pageCount }, (_, i) => i + 1);
  if (
    !selection.length ||
    selection.length > 32 ||
    new Set(selection).size !== selection.length ||
    selection.some((page) => !Number.isInteger(page) || page < 1 || page > pageCount)
  )
    throw Error("Selecione entre 1 e 32 páginas do documento, sem repetições.");
  const pages: ContractPage[] = [];
  const warnings: string[] = [];
  if (selection.length < pageCount)
    warnings.push("Seleção parcial. Confira anexos, valores e condições das páginas omitidas.");
  const language = existsSync("/usr/share/tesseract-ocr/5/tessdata/por.traineddata") ? "por" : "eng";
  if (opts.ocr && !opts.manual) {
    warnings.push("Confira o OCR com o original, especialmente datas e valores.");
    if (language === "eng") warnings.push("Idioma português ausente no Tesseract. OCR em inglês.");
  }
  let length = 0;
  for (const page of selection) {
    signal.throwIfAborted();
    const range = ["-f", String(page), "-l", String(page)];
    let text = "";
    const method = opts.manual ? "manual" : opts.ocr ? "ocr" : "text";
    if (method === "ocr") {
      const pixels = await read(
        "pdftoppm",
        [...range, "-scale-to", "2400", "-gray", "-singlefile", "-"],
        bytes,
        signal,
      );
      text = (await read("tesseract", ["stdin", "stdout", "-l", language, "--psm", "6"], pixels, signal)).toString();
    } else if (method === "text") {
      text = (await read("pdftotext", [...range, "-layout", "-enc", "UTF-8", "-", "-"], bytes, signal)).toString();
    }
    text = text
      .normalize("NFC")
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n+/g, "\n")
      .trim();
    length += text.length;
    if (length > 80_000) throw Error("Texto acima do limite. Selecione menos páginas.");
    if (method !== "manual" && (!text || text.includes("�")))
      warnings.push(`Página ${page} sem texto confiável. Use OCR ou preencha manualmente.`);
    pages.push({ page, text, method });
    opts.onProgress?.(pages.length, selection.length);
  }
  signal.throwIfAborted();
  return { pages, warnings, pageCount };
}
