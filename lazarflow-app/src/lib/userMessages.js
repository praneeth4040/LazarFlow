// Only display app-owned copy. HTTP bodies, validation details, exception
// messages and payment provider descriptions can contain account data.
export function extractApiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
    if (error?.code === 'ERR_NETWORK') return 'Check your internet connection and try again.';
    if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
        return 'The request took too long. Please try again.';
    }
    switch (error?.response?.status) {
        case 413: return 'This file is too large. Choose a smaller file and try again.';
        case 429: return 'Please wait a moment before trying again.';
        default: return fallback;
    }
}
