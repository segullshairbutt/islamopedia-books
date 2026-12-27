// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeFirebase } from "./fake-firebase.js";
import { ADMIN, AHMED, CONTENT, SARA, storedRequest, timestamp } from "./fixtures.js";

const connection = vi.hoisted(() => ({ getFirebase: undefined }));
vi.mock("../../static/billing/firebase.js", () => ({ getFirebase: () => connection.getFirebase() }));

const HTML = readFileSync(resolve(import.meta.dirname, "../../static/billing/index.html"), "utf8");
const LIVE = "https://islamopedia-books.web.app/billing/";
const ISSUES = [
    { number: 500, title: "A pull request", pull_request: {} },
    { number: 14, title: "Volume 4: chapter 5" },
    { number: CONTENT.issue, title: CONTENT.issueTitle },
];

const $ = (id) => document.getElementById(id);
const settle = () => new Promise((done) => setTimeout(done));
const text = (node) => node.textContent.replace(/\s+/g, " ").trim();
const visibleView = () => document.querySelector("main > section:not([hidden])").id;
const buttons = (label) => [...document.querySelectorAll("main > section:not([hidden]) button")]
    .filter((button) => button.textContent === label);

let windowListeners = [];

// Loads the billing page and starts its code with a fake Firebase and GitHub.
async function openPage({ url = LIVE, documents = [], user = null, issues = ISSUES, getFirebase } = {}) {
    jsdom.reconfigure({ url });
    document.documentElement.innerHTML = HTML.replace(/<script[\s\S]*<\/script>/, "");
    Element.prototype.scrollIntoView = () => {};
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("confirm", vi.fn(() => true));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: issues !== null, status: issues ? 200 : 403, json: async () => issues })));

    // Listeners on window outlive the document, so they are removed after a test.
    const { addEventListener } = window;
    vi.spyOn(window, "addEventListener").mockImplementation((...listener) => {
        windowListeners.push(listener);
        addEventListener.apply(window, listener);
    });

    const firebase = createFakeFirebase(documents);
    connection.getFirebase = getFirebase ?? vi.fn(async () => firebase.connection);
    vi.resetModules();
    await import("../../static/billing/page.js");
    await settle();
    if (user) {
        firebase.signIn(user);
        await settle();
    }
    return firebase;
}

afterEach(() => {
    windowListeners.forEach((listener) => window.removeEventListener(...listener));
    windowListeners = [];
});

async function click(target) {
    (typeof target === "string" ? $(target) : target).click();
    await settle();
}

function enter(id, value) {
    $(id).value = value;
    $(id).dispatchEvent(new Event("input", { bubbles: true }));
    $(id).dispatchEvent(new Event("change", { bubbles: true }));
}

function press(key, id = "issueSearch") {
    $(id).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function fillRequest() {
    enter("issueSearch", String(CONTENT.issue));
    press("Enter");
    enter("pages", CONTENT.pages);
    enter("amount", CONTENT.amount);
    enter("description", CONTENT.description);
}

// The options that a search field currently offers.
const options = (id) => [...$(`${id}-options`).children].map(text);

function choose(id, query) {
    enter(id, query);
    press("Enter", id);
}

const ownRows = () => [...$("ownRequests").children].map(text);
const adminRows = () => [...$("requests").children].map(text);
const statusTabs = () => [...$("filters").children].map(text);

describe("views and sign-in", () => {
    it.each([
        { description: "a signed-out visitor", url: LIVE, user: null, expected: "signInView" },
        { description: "a signed-out visitor at #admin", url: `${LIVE}#admin`, user: null, expected: "loginView" },
        { description: "a requester", url: LIVE, user: AHMED, expected: "formView" },
        { description: "a requester at #admin", url: `${LIVE}#admin`, user: AHMED, expected: "loginView" },
        { description: "the admin", url: LIVE, user: ADMIN, expected: "adminView" },
        { description: "the admin at #admin", url: `${LIVE}#admin`, user: ADMIN, expected: "adminView" },
    ])("shows $expected to $description", async ({ url, user, expected }) => {
        await openPage({ url, user });
        expect(visibleView()).toBe(expected);
    });

    it("is off in previews and does not connect", async () => {
        await openPage({ url: "https://islamopedia-books--pr1-x.web.app/billing/#admin" });
        expect(visibleView()).toBe("previewView");
        expect(connection.getFirebase).not.toHaveBeenCalled();
    });

    it("explains when it cannot connect", async () => {
        await openPage({ getFirebase: async () => { throw new Error("offline"); } });
        expect(visibleView()).toBe("loadingView");
        expect($("loadingMessage").textContent).toContain("could not connect");
    });

    it("signs in with Google and picks up the user", async () => {
        await openPage();
        await click("googleButton");
        expect(visibleView()).toBe("formView");
        expect($("name").value).toBe(AHMED.displayName);
        expect($("accountEmail").textContent).toBe(AHMED.email);
    });

    it.each([
        { description: "explains a blocked window", code: "auth/popup-blocked", expected: "blocked the Google window" },
        { description: "says nothing after a cancelled sign-in", code: "auth/popup-closed-by-user", expected: "" },
        { description: "reports other errors", code: "auth/network-request-failed", expected: "Sign-in failed" },
    ])("$description", async ({ code, expected }) => {
        const firebase = await openPage();
        firebase.failure = Object.assign(new Error(code), { code });
        await click("googleButton");
        expect(visibleView()).toBe("signInView");
        if (expected) expect($("googleMessage").textContent).toContain(expected);
        else expect($("googleMessage").textContent).toBe("");
    });

    it.each([
        { description: "the admin", email: ADMIN.email, password: "correct", view: "adminView", message: "" },
        { description: "a wrong password", email: ADMIN.email, password: "wrong", view: "loginView", message: "The email or password is not correct." },
        { description: "another account", email: "other@example.com", password: "correct", view: "loginView", message: "This account is not the billing admin." },
    ])("handles the password sign-in of $description", async ({ email, password, view, message }) => {
        await openPage({ url: `${LIVE}#admin` });
        enter("email", email);
        enter("password", password);
        await click("loginButton");
        expect(visibleView()).toBe(view);
        expect($("loginMessage").textContent).toBe(message);
    });

    it("leaves nothing behind after signing out", async () => {
        await openPage({ user: AHMED, documents: [{ id: "a", ...storedRequest() }] });
        fillRequest();
        await click("requesterLogoutButton");
        expect(visibleView()).toBe("signInView");
        expect(ownRows()).toEqual([]);
        expect([$("name").value, $("pages").value, $("issueSearch").value]).toEqual(["", "", ""]);
    });
});

describe("issue search", () => {
    it("offers open issues without pull requests", async () => {
        await openPage({ user: AHMED });
        await click("issueSearch");
        expect(options("issueSearch")).toEqual(["#14Volume 4: chapter 5", `#7${CONTENT.issueTitle}`]);
    });

    it("selects an issue by keyboard", async () => {
        await openPage({ user: AHMED });
        await click("issueSearch");
        press("ArrowDown");
        press("ArrowDown");
        press("Enter");
        expect($("issueSearch").value).toBe(`#7 ${CONTENT.issueTitle}`);
        expect($("issueSearch-options").parentElement.hidden).toBe(true);
    });

    it("selects an issue by click", async () => {
        await openPage({ user: AHMED });
        enter("issueSearch", "chapter");
        await click($("issueSearch-options").children[0]);
        expect($("issueSearch").value).toBe("#14 Volume 4: chapter 5");
    });

    it("accepts a complete number when leaving the field", async () => {
        await openPage({ user: AHMED });
        enter("issueSearch", "#14");
        $("issueSearch").dispatchEvent(new Event("blur"));
        expect($("issueSearch").value).toBe("#14 Volume 4: chapter 5");
    });

    it("does not submit text that is no issue", async () => {
        const firebase = await openPage({ user: AHMED });
        fillRequest();
        enter("issueSearch", "zzz");
        expect($("issueSearch-status").textContent).toBe("No open issue matches your search.");
        press("Escape");
        await click("submitButton");
        expect(firebase.documents.size).toBe(0);
    });

    it("asks for the number when GitHub is not available", async () => {
        const firebase = await openPage({ user: AHMED, issues: null });
        expect($("issueSearchField").hidden).toBe(true);
        enter("issueNumber", "12");
        enter("pages", "1");
        enter("amount", "5");
        await click("submitButton");
        expect([...firebase.documents.values()]).toMatchObject([{ issue: 12, issueTitle: "" }]);
    });
});

describe("requester", () => {
    const documents = () => [
        { id: "waiting", ...storedRequest() },
        { id: "approved", ...storedRequest({ status: "approved", issue: 14, issueTitle: "Volume 4", createdAt: timestamp("2026-12-01") }) },
        { id: "foreign", ...storedRequest({ uid: SARA.uid, email: SARA.email }) },
    ];

    it("creates a request with exactly the fields that the rules accept", async () => {
        const firebase = await openPage({ user: AHMED });
        fillRequest();
        await click("submitButton");
        expect([...firebase.documents.values()]).toEqual([
            { ...CONTENT, uid: AHMED.uid, email: AHMED.email, status: "pending", createdAt: expect.anything() },
        ]);
        expect(ownRows()).toHaveLength(1);
        expect($("toast").textContent).toBe("Request submitted.");
        expect([$("name").value, $("pages").value]).toEqual([AHMED.displayName, ""]);
    });

    it("keeps the input when saving fails", async () => {
        const firebase = await openPage({ user: AHMED });
        fillRequest();
        firebase.failure = new Error("denied");
        await click("submitButton");
        expect($("formMessage").textContent).toContain("was not submitted");
        expect($("pages").value).toBe(String(CONTENT.pages));
        expect($("submitButton").disabled).toBe(false);
    });

    it("lists only own requests, and only waiting ones can be changed", async () => {
        await openPage({ user: AHMED, documents: documents() });
        expect(ownRows()).toHaveLength(2);
        expect(ownRows()[0]).toMatch(/PKR 6,000.*Waiting for approval.*Edit.*Remove/);
        expect(ownRows()[1]).toMatch(/Approved$/);
    });

    it("edits a waiting request", async () => {
        const firebase = await openPage({ user: AHMED, documents: documents() });
        await click(buttons("Edit")[0]);
        expect([$("formTitle").textContent, $("amount").value]).toEqual(["Edit your request", "6000"]);
        enter("amount", "7000");
        await click("submitButton");
        expect(firebase.documents.get("waiting")).toMatchObject({ ...CONTENT, amount: 7000, status: "pending" });
        expect(firebase.documents.size).toBe(3);
        expect($("formTitle").textContent).toBe("Request a payment");
    });

    it("keeps the issue title when editing without the issue list", async () => {
        const firebase = await openPage({ user: AHMED, documents: documents(), issues: null });
        await click(buttons("Edit")[0]);
        enter("pages", "41");
        await click("submitButton");
        expect(firebase.documents.get("waiting")).toMatchObject({ ...CONTENT, pages: 41 });
    });

    it("cancels editing without a change", async () => {
        const firebase = await openPage({ user: AHMED, documents: documents() });
        await click(buttons("Edit")[0]);
        enter("amount", "7000");
        await click("cancelEditButton");
        expect(firebase.documents.get("waiting").amount).toBe(CONTENT.amount);
        expect([$("formTitle").textContent, $("amount").value]).toEqual(["Request a payment", ""]);
    });

    it("stops editing when the request is approved in the meantime", async () => {
        const firebase = await openPage({ user: AHMED, documents: documents() });
        await click(buttons("Edit")[0]);
        firebase.change("waiting", { status: "approved" });
        expect($("formTitle").textContent).toBe("Request a payment");
        expect($("toast").textContent).toBe("This request can no longer be edited.");
        expect(buttons("Edit")).toHaveLength(0);
    });

    it.each([[true, false], [false, true]])("when removal is confirmed: %s, the request remains: %s", async (confirmed, remains) => {
        const firebase = await openPage({ user: AHMED, documents: documents() });
        confirm.mockReturnValue(confirmed);
        await click(buttons("Remove")[0]);
        expect(firebase.documents.has("waiting")).toBe(remains);
    });
});

describe("admin", () => {
    const documents = () => [
        { id: "1", ...storedRequest({ amount: 1000, createdAt: timestamp("2026-12-20T23:30:00") }) },
        { id: "2", ...storedRequest({ amount: 2000, status: "done", issue: 14, issueTitle: "Volume 4", createdAt: timestamp("2026-11-02") }) },
        { id: "3", ...storedRequest({ amount: 4000, uid: SARA.uid, email: SARA.email, name: "Sara Ali", createdAt: timestamp("2026-12-10T00:00:00") }) },
    ];

    it("shows waiting requests of all users, with counts and totals", async () => {
        await openPage({ user: ADMIN, documents: documents() });
        expect(adminRows()).toHaveLength(2);
        expect(adminRows()[0]).toContain(AHMED.email);
        expect(statusTabs()).toEqual(["Waiting (2)PKR 5,000", "Approved (0)PKR 0", "Done (1)PKR 2,000", "All (3)PKR 7,000"]);
    });

    it("approves a request, marks it as done and moves it back", async () => {
        const firebase = await openPage({ user: ADMIN, documents: documents() });
        const request = () => firebase.documents.get("1");

        await click(buttons("Approve")[0]);
        expect(request()).toMatchObject({ status: "approved", approvedAt: expect.anything(), paidAt: null });

        await click($("filters").children[1]);
        await click(buttons("Mark as done")[0]);
        expect(request()).toMatchObject({ status: "done", approvedAt: expect.anything(), paidAt: expect.anything() });

        await click($("filters").children[2]);
        await click(buttons("Move back")[0]);
        expect(request()).toMatchObject({ status: "approved", approvedAt: expect.anything(), paidAt: null });
    });

    it("reports a change that was not saved", async () => {
        const firebase = await openPage({ user: ADMIN, documents: documents() });
        firebase.failure = new Error("denied");
        await click(buttons("Approve")[0]);
        expect(firebase.documents.get("1").status).toBe("pending");
        expect($("toast").textContent).toBe("The change was not saved. Try again.");
    });

    it.each([
        { description: "user", search: { filterUser: "sara" }, dates: {}, expected: "All (1)PKR 4,000" },
        { description: "issue", search: { filterIssue: "#14" }, dates: {}, expected: "All (1)PKR 2,000" },
        { description: "date range", search: {}, dates: { filterFrom: "2026-12-10", filterTo: "2026-12-20" }, expected: "All (2)PKR 5,000" },
        { description: "user and date", search: { filterUser: "ahmed" }, dates: { filterFrom: "2026-12-01" }, expected: "All (1)PKR 1,000" },
    ])("filters by $description and clears the filters", async ({ search, dates, expected }) => {
        await openPage({ user: ADMIN, documents: documents() });
        Object.entries(search).forEach(([id, query]) => choose(id, query));
        Object.entries(dates).forEach(([id, value]) => enter(id, value));
        expect(statusTabs()[3]).toBe(expected);
        await click("clearFilters");
        expect(statusTabs()[3]).toBe("All (3)PKR 7,000");
        expect([$("filterUser").value, $("filterIssue").value, $("clearFilters").hidden]).toEqual(["", "", true]);
    });

    it("offers the users and issues of the requests and searches them", async () => {
        await openPage({ user: ADMIN, documents: documents() });
        await click("filterUser");
        expect(options("filterUser")).toEqual(["Ahmed Khanahmed@example.com", "Sara Alisara@example.com"]);
        enter("filterUser", "SARA@");
        expect(options("filterUser")).toEqual(["Sara Alisara@example.com"]);
        enter("filterUser", "zzz");
        expect($("filterUser-status").textContent).toBe("No user matches your search.");
        enter("filterIssue", "volume");
        expect(options("filterIssue")).toEqual(["#14Volume 4"]);
    });

    it("does not filter by text that was not selected", async () => {
        await openPage({ user: ADMIN, documents: documents() });
        enter("filterUser", "sar");
        expect(statusTabs()[3]).toBe("All (3)PKR 7,000");
        $("filterUser").dispatchEvent(new Event("blur"));
        expect($("filterUser").value).toBe("");
    });

    it("shows all requests again when the text of a filter is deleted", async () => {
        await openPage({ user: ADMIN, documents: documents() });
        choose("filterUser", "sara");
        expect(statusTabs()[3]).toBe("All (1)PKR 4,000");
        enter("filterUser", "");
        expect(statusTabs()[3]).toBe("All (3)PKR 7,000");
    });

    it("keeps the filters when a request changes", async () => {
        const firebase = await openPage({ user: ADMIN, documents: documents() });
        choose("filterUser", "sara");
        firebase.change("3", { status: "approved" });
        expect($("filterUser").value).toBe("Sara Ali (sara@example.com)");
        expect($("listMessage").textContent).toBe("No requests match these filters.");
    });

    it("shows names and titles as text, never as HTML", async () => {
        await openPage({ user: ADMIN, documents: [{ id: "x", ...storedRequest({ name: "<img src=x>", issueTitle: "<b>bold</b>" }) }] });
        expect($("requests").querySelector("img, b")).toBeNull();
        expect(adminRows()[0]).toContain("<img src=x>");
    });
});
