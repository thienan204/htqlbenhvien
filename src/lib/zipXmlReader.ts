import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js';

export interface XmlTextSource {
    fileName: string;
    readText: () => Promise<string>;
}

export interface CollectedXmlSources {
    sources: XmlTextSource[];
    xmlFilesCount: number;
    zipFilesCount: number;
    ignoredFiles: string[];
    cleanup: () => Promise<void>;
}

function isMacOsMetadataEntry(entryPath: string): boolean {
    const normalized = entryPath.replace(/\\/g, '/');
    const baseName = normalized.split('/').pop() || normalized;
    return normalized.startsWith('__MACOSX/') || baseName.startsWith('._');
}

function extractDisplayFileName(entryPath: string): string {
    const normalized = entryPath.replace(/\\/g, '/');
    return normalized.split('/').pop() || normalized;
}

/**
 * Gom danh sách nguồn đọc XML từ danh sách File người dùng tải lên (.xml và/hoặc .zip).
 * - File .xml rời: đọc trực tiếp bằng file.text() (giữ nguyên hành vi cũ).
 * - File .zip: dùng ZipReader(BlobReader) đọc lười từng entry .xml theo batch,
 *   không giải nén toàn bộ dung lượng lớn vào RAM cùng lúc.
 */
export async function collectXmlSourcesFromFiles(files: File[]): Promise<CollectedXmlSources> {
    const sources: XmlTextSource[] = [];
    const ignoredFiles: string[] = [];
    const readersToClose: ZipReader<Blob>[] = [];
    let xmlFilesCount = 0;
    let zipFilesCount = 0;

    for (const file of files) {
        const lowerName = file.name.toLowerCase();

        if (lowerName.endsWith('.xml')) {
            xmlFilesCount++;
            sources.push({
                fileName: file.name,
                readText: () => file.text(),
            });
            continue;
        }

        if (lowerName.endsWith('.zip')) {
            zipFilesCount++;
            const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
            readersToClose.push(reader);

            const entries = await reader.getEntries();
            for (const entry of entries) {
                if (entry.directory) continue;
                if (isMacOsMetadataEntry(entry.filename)) continue;
                if (!entry.filename.toLowerCase().endsWith('.xml')) continue;

                const fileEntry = entry;
                const displayName = extractDisplayFileName(fileEntry.filename);
                sources.push({
                    fileName: displayName,
                    readText: () => fileEntry.getData(new TextWriter()),
                });
            }
            continue;
        }

        ignoredFiles.push(file.name);
    }

    const cleanup = async () => {
        await Promise.allSettled(readersToClose.map(r => r.close()));
    };

    return {
        sources,
        xmlFilesCount,
        zipFilesCount,
        ignoredFiles,
        cleanup,
    };
}

