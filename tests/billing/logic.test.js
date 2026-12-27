import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
    ADMIN_UID, criteriaOptions, findIssues, findUsers, isLocal, isPreview, issueByNumber, issueLabel,
    matchesCriteria, money, newestFirst, roleOf, statusChange, totalAmount,
} from "../../static/billing/logic.js";
import { ADMIN, AHMED, storedRequest, timestamp } from "./fixtures.js";

const ISSUES = [
    { number: 44, title: "Add dark mode" },
    { number: 14, title: "Volume 4: chapter 5" },
    { number: 7, title: "البدایہ والنہایہ جلد چہارم" },
    { number: 4, title: "Volume 1: chapter 2" },
];

describe("findIssues", () => {
    it.each([
        { description: "everything for an empty search", query: "", expected: [44, 14, 7, 4] },
        { description: "the exact number first", query: "4", expected: [4, 44, 14] },
        { description: "a number with #", query: "#14", expected: [14] },
        { description: "words in any order and case", query: "CHAPTER volume 5", expected: [14] },
        { description: "Urdu text typed with Arabic letters", query: "البدايه", expected: [7] },
        { description: "nothing when no issue matches", query: "zzz", expected: [] },
    ])("finds $description", ({ query, expected }) => {
        expect(findIssues(ISSUES, query).map(({ number }) => number)).toEqual(expected);
    });
});

describe("issueByNumber", () => {
    it.each([["14", 14], [" #14 ", 14], ["1", undefined], ["", undefined]])("finds for '%s' the issue %s", (query, expected) => {
        expect(issueByNumber(ISSUES, query)?.number).toBe(expected);
    });
});

describe("findUsers", () => {
    const USERS = [
        { uid: "ahmed", name: "Ahmed Khan", email: "ahmed@example.com" },
        { uid: "ali", name: "علي", email: "ali@example.org" },
    ];

    it.each([
        { description: "everyone for an empty search", query: "", expected: ["ahmed", "ali"] },
        { description: "part of a name", query: "KHAN", expected: ["ahmed"] },
        { description: "part of an email", query: "example.org", expected: ["ali"] },
        { description: "an Arabic name typed with Urdu letters", query: "علی", expected: ["ali"] },
        { description: "nobody when no user matches", query: "zzz", expected: [] },
    ])("finds $description", ({ query, expected }) => {
        expect(findUsers(USERS, query).map(({ uid }) => uid)).toEqual(expected);
    });
});

describe("matchesCriteria", () => {
    const request = storedRequest({ createdAt: timestamp("2026-12-20T23:30:00") });

    it.each([
        { description: "no criteria", criteria: {}, expected: true },
        { description: "the same user", criteria: { user: "ahmed" }, expected: true },
        { description: "another user", criteria: { user: "sara" }, expected: false },
        { description: "the same issue", criteria: { issue: 7 }, expected: true },
        { description: "another issue", criteria: { issue: 14 }, expected: false },
        { description: "a range that ends on the day", criteria: { to: "2026-12-20" }, expected: true },
        { description: "a range that ends the day before", criteria: { to: "2026-12-19" }, expected: false },
        { description: "a range that starts on the day", criteria: { from: "2026-12-20" }, expected: true },
        { description: "a range that starts the day after", criteria: { from: "2026-12-21" }, expected: false },
        { description: "one criterion that fails", criteria: { user: "ahmed", issue: 14 }, expected: false },
    ])("returns $expected for $description", ({ criteria, expected }) => {
        expect(matchesCriteria(request, criteria)).toBe(expected);
    });

    it("includes the first moment of the start day", () => {
        const midnight = storedRequest({ createdAt: timestamp("2026-12-20T00:00:00") });
        expect(matchesCriteria(midnight, { from: "2026-12-20" })).toBe(true);
    });
});

describe("criteriaOptions", () => {
    it("offers each user and issue once, with the newest name and a known title", () => {
        const { users, issues } = criteriaOptions([
            storedRequest({ uid: "sara", email: "sara@example.com", name: "Sara Ali", issue: 7, issueTitle: "" }),
            storedRequest({ name: "Ahmed Khan", issue: 7, issueTitle: "Volume 4" }),
            storedRequest({ name: "Ahmed K.", issue: 14, issueTitle: "" }),
        ]);
        expect(users).toEqual([
            { uid: "ahmed", name: "Ahmed Khan", email: "ahmed@example.com" },
            { uid: "sara", name: "Sara Ali", email: "sara@example.com" },
        ]);
        expect(issues).toEqual([{ number: 14, title: "" }, { number: 7, title: "Volume 4" }]);
    });
});

describe("statusChange", () => {
    it.each([
        { description: "approving", current: "pending", target: "approved", expected: { status: "approved", approvedAt: "now", paidAt: null } },
        { description: "marking as done", current: "approved", target: "done", expected: { status: "done", paidAt: "now" } },
        { description: "moving a done request back, keeping its approval date", current: "done", target: "approved", expected: { status: "approved", paidAt: null } },
        { description: "moving an approved request back", current: "approved", target: "pending", expected: { status: "pending", approvedAt: null, paidAt: null } },
    ])("covers $description", ({ current, target, expected }) => {
        expect(statusChange(current, target, "now")).toEqual(expected);
    });
});

describe("roleOf", () => {
    it.each([
        { description: "the admin account", user: ADMIN, expected: "admin" },
        { description: "a Google account", user: AHMED, expected: "requester" },
        { description: "another password account", user: { uid: "x", providerData: [{ providerId: "password" }] }, expected: null },
        { description: "nobody", user: null, expected: null },
    ])("returns $expected for $description", ({ user, expected }) => {
        expect(roleOf(user)).toBe(expected);
    });

    it("uses the same admin uid as the Firestore rules", () => {
        const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
        expect(rules).toContain(`request.auth.uid == '${ADMIN_UID}'`);
    });
});

describe("environment", () => {
    it.each([
        { hostname: "islamopedia-books.web.app", preview: false, local: false },
        { hostname: "islamopedia-books.firebaseapp.com", preview: false, local: false },
        { hostname: "islamopedia-books--pr43-feat-x-ab12cd.web.app", preview: true, local: false },
        { hostname: "localhost", preview: false, local: true },
        { hostname: "127.0.0.1", preview: false, local: true },
    ])("recognises $hostname", ({ hostname, preview, local }) => {
        expect(isPreview(hostname)).toBe(preview);
        expect(isLocal(hostname)).toBe(local);
    });
});

describe("amounts and order", () => {
    it.each([[6000, "PKR 6,000"], [1500.5, "PKR 1,500.50"], [0, "PKR 0"]])("formats %d as %s", (amount, expected) => {
        // Intl separates the currency with a no-break space.
        expect(money.format(amount).replace(/\s/g, " ")).toBe(expected);
    });

    it("adds up amounts", () => {
        expect(totalAmount([storedRequest({ amount: 1000 }), storedRequest({ amount: 500.5 })])).toBe(1500.5);
        expect(totalAmount([])).toBe(0);
    });

    it("puts the newest request first", () => {
        const older = storedRequest({ createdAt: timestamp("2026-01-01") });
        const newer = storedRequest({ createdAt: timestamp("2026-02-01") });
        expect(newestFirst([older, newer])).toEqual([newer, older]);
    });

    it("labels an issue without a title by its number", () => {
        expect(issueLabel({ number: 7, title: "" })).toBe("#7");
    });
});
