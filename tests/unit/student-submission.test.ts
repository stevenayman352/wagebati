import { describe, it, expect } from "vitest";
import {
  buildStudentSubmissionName,
  buildStudentSubmissionStoragePath,
  submissionExtension
} from "@/lib/student-submission";

describe("buildStudentSubmissionName", () => {
  it("uses the code alone for the first submission", () => {
    expect(buildStudentSubmissionName("2504012", 1)).toBe("2504012");
  });

  it("appends the zero-based suffix after the first", () => {
    expect(buildStudentSubmissionName("2504012", 2)).toBe("2504012-1");
    expect(buildStudentSubmissionName("2504012", 12)).toBe("2504012-11");
  });

  it("rejects a non-positive or fractional number", () => {
    expect(() => buildStudentSubmissionName("2504012", 0)).toThrow();
    expect(() => buildStudentSubmissionName("2504012", -1)).toThrow();
    expect(() => buildStudentSubmissionName("2504012", 1.5)).toThrow();
  });

  it("replaces path separators so the object stays in its folder", () => {
    expect(buildStudentSubmissionName("a/b\\c", 1)).toBe("a_b_c");
  });
});

describe("submissionExtension", () => {
  it("uses an accepted file extension", () => {
    expect(submissionExtension("VID_001.mp4", "video/mp4")).toBe("mp4");
    expect(submissionExtension("clip.MOV", "video/quicktime")).toBe("mov");
    expect(submissionExtension("voice.mp3", "audio/mpeg")).toBe("mp3");
  });

  it("falls back to the MIME type when the name has no usable extension", () => {
    expect(submissionExtension("blob", "video/mp4")).toBe("mp4");
    expect(submissionExtension("voice", "audio/mpeg")).toBe("mp3");
    expect(submissionExtension(null, "video/quicktime")).toBe("mov");
  });

  it("rejects media it does not store by code", () => {
    expect(submissionExtension("photo.jpg", "image/jpeg")).toBeNull();
    expect(submissionExtension("clip.mkv", "video/x-matroska")).toBeNull();
    expect(submissionExtension("file.exe", "application/octet-stream")).toBeNull();
  });
});

describe("buildStudentSubmissionStoragePath", () => {
  it("keeps the conversation prefix and only changes the last segment", () => {
    expect(
      buildStudentSubmissionStoragePath("conv-1", "2504012", 3, "mp4")
    ).toBe("message-media/conv-1/2504012-2.mp4");
  });

  it("shares one sequence across video and voice", () => {
    expect(
      buildStudentSubmissionStoragePath("conv-1", "2504012", 1, "mp4")
    ).toBe("message-media/conv-1/2504012.mp4");
    expect(
      buildStudentSubmissionStoragePath("conv-1", "2504012", 2, "mp3")
    ).toBe("message-media/conv-1/2504012-1.mp3");
  });
});
