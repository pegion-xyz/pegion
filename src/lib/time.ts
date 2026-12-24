/** Current unix time in seconds (server pages compare report deadlines with it). */
export const unixNow = () => Math.floor(Date.now() / 1000);
