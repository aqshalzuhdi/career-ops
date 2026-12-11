

export function createLatestRequest() {
  let latest = 0;
  return {
    
    start() {
      latest += 1;
      return latest;
    },
    
    isLatest(ticket) {
      return ticket === latest;
    },
    
    cancel() {
      latest += 1;
    },
  };
}
