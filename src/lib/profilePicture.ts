export const MAX_PROFILE_PICTURE_BYTES = 2 * 1024 * 1024;
export const PROFILE_PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ProfilePictureType = (typeof PROFILE_PICTURE_TYPES)[number];

/** Sniff magic bytes — never trust the client's claimed type. */
export function sniffProfilePictureType(bytes: Uint8Array): ProfilePictureType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((b,i)=>bytes[i]===b)) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP") return "image/webp";
  return null;
}
export function validateProfilePicture(bytes: Uint8Array): { ok: true; type: ProfilePictureType } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok:false, error:"Choose a picture first." };
  if (bytes.length > MAX_PROFILE_PICTURE_BYTES) return { ok:false, error:"Picture is too large — choose one under 2 MB." };
  const type = sniffProfilePictureType(bytes);
  if (!type) return { ok:false, error:"Use a JPG, PNG or WebP picture." };
  return { ok:true, type };
}
