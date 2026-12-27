import { ADMIN_UID } from "../../static/billing/logic.js";

export const ADMIN = { uid: ADMIN_UID, email: "admin@example.com", providerData: [{ providerId: "password" }] };
export const AHMED = { uid: "ahmed", email: "ahmed@example.com", displayName: "Ahmed Khan", providerData: [{ providerId: "google.com" }] };
export const SARA = { uid: "sara", email: "sara@example.com", displayName: "Sara Ali", providerData: [{ providerId: "google.com" }] };

// A stand-in for the Firestore Timestamp.
export function timestamp(date) {
    const value = new Date(date);
    return { toDate: () => value, toMillis: () => value.getTime() };
}

// What the form lets a requester enter. The page tests check that the page
// stores exactly these fields, and the rules tests check that they are accepted.
export const CONTENT = {
    name: "Ahmed Khan", issue: 7, issueTitle: "البدایہ والنہایہ جلد چہارم",
    pages: 40, amount: 6000, description: "Proofreading",
};

export function storedRequest(fields = {}) {
    return {
        ...CONTENT, uid: AHMED.uid, email: AHMED.email, status: "pending",
        createdAt: timestamp("2026-12-10T12:00:00"), ...fields,
    };
}
