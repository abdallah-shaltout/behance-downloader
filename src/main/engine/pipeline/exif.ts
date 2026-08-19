import * as fs from 'node:fs';
import piexif, { TagValues, type IExifElement, type IExif } from 'piexif-ts';

export type ExifPayload = {
  site: 'Behance';
  id: string;
  title: string;
  owners: string;
  url: string;
  image: string;
};

// Writes project metadata into a JPEG's EXIF ImageDescription tag. Only JPEGs
// are touched (piexif can't write EXIF into PNG/GIF). Unlike v3's
// readFileSync -> toString('binary') -> ... -> writeFileSync (three full
// in-memory copies of the file, synchronously, on whichever thread calls
// this), this function is meant to be invoked from exif.worker.ts so the
// copies happen off the main thread (fixes P10).
export function writeExifDescription(filePath: string, payload: ExifPayload): void {
  if (!/\.jpe?g$/i.test(filePath)) return;

  const fileAsBinaryString = fs.readFileSync(filePath).toString('binary');
  let exifData: IExif;
  try {
    exifData = piexif.load(fileAsBinaryString);
  } catch {
    exifData = {};
  }

  const json = JSON.stringify(payload);

  if (Object.keys(exifData).length === 0) {
    const zeroth: IExifElement = {};
    zeroth[TagValues.ImageIFD.ImageDescription] = json;
    zeroth[TagValues.ImageIFD.Software] = 'BeDownloader app by ViRT1ST';
    exifData = { '0th': zeroth };
  } else {
    const zeroth = (exifData['0th'] ?? {}) as IExifElement;
    zeroth[TagValues.ImageIFD.ImageDescription] = json;
    exifData['0th'] = zeroth;
  }

  const newExifBinary = piexif.dump(exifData);
  const newPhotoData = piexif.insert(newExifBinary, fileAsBinaryString);
  fs.writeFileSync(filePath, Buffer.from(newPhotoData, 'binary'));
}
