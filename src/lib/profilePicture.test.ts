import { describe, expect, it } from "vitest";
import { validateProfilePicture, MAX_PROFILE_PICTURE_BYTES } from "./profilePicture";
describe("profile picture validation", () => {
  it("accepts jpeg/png/webp by magic bytes", () => {
    expect(validateProfilePicture(new Uint8Array([0xff,0xd8,0xff,0]))).toEqual({ok:true,type:"image/jpeg"});
    expect(validateProfilePicture(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))).toEqual({ok:true,type:"image/png"});
    const webp=new Uint8Array(12); webp.set([82,73,70,70],0); webp.set([87,69,66,80],8);
    expect(validateProfilePicture(webp)).toEqual({ok:true,type:"image/webp"});
  });
  it("rejects disguised and oversized files", () => {
    expect(validateProfilePicture(new TextEncoder().encode("<svg onload=alert(1)>")).ok).toBe(false);
    const big=new Uint8Array(MAX_PROFILE_PICTURE_BYTES+1); big.set([0xff,0xd8,0xff]);
    expect(validateProfilePicture(big).ok).toBe(false);
  });
});
