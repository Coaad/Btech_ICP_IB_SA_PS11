export const analyze = async () => {
  throw Object.assign(new Error("Voice analysis is not available until the M4 pipeline is integrated"), {
    code: "STT_UNAVAILABLE"
  });
};
