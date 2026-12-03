import { describe, expect, it } from "vitest";
import { isCommonPassword } from "./commonPasswords";

describe("isCommonPassword", () => {
  it("blocks the classic worst passwords", () => {
    expect(isCommonPassword("passwordpassword")).toBe(true);
    expect(isCommonPassword("123456789012")).toBe(true);
    expect(isCommonPassword("qwertyuiop12")).toBe(true);
    expect(isCommonPassword("letmeinletmein")).toBe(true);
    expect(isCommonPassword("welcome123456")).toBe(true);
    expect(isCommonPassword("adminadmin123")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isCommonPassword("PasswordPassword")).toBe(true);
    expect(isCommonPassword("PASSWORDPASSWORD")).toBe(true);
  });

  it("blocks anything containing 'password'", () => {
    expect(isCommonPassword("myPassword123!")).toBe(true);
  });

  it("blocks one character repeated", () => {
    expect(isCommonPassword("aaaaaaaaaaaa")).toBe(true);
    expect(isCommonPassword("777777777777")).toBe(true);
  });

  it("blocks a short piece repeated", () => {
    expect(isCommonPassword("testtesttest")).toBe(true);
    expect(isCommonPassword("abcabcabcabc")).toBe(true);
    expect(isCommonPassword("johnjohnjohn")).toBe(true);
  });

  it("allows strong, non-patterned passwords", () => {
    expect(isCommonPassword("correct horse battery staple")).toBe(false);
    expect(isCommonPassword("K8$mango-river-42")).toBe(false);
    expect(isCommonPassword("Aisha studies hard 2026!")).toBe(false);
  });
});
