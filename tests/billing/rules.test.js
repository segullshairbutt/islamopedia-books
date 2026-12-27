// Runs against the Firestore emulator: npm run test:rules
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
    collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, AHMED, CONTENT, SARA, storedRequest } from "./fixtures.js";

const REQUESTS = "paymentRequests";
let environment;

const signedIn = ({ uid, email }, provider) =>
    environment.authenticatedContext(uid, { email, firebase: { sign_in_provider: provider } }).firestore();

const ACTORS = {
    ahmed: () => signedIn(AHMED, "google.com"),
    sara: () => signedIn(SARA, "google.com"),
    admin: () => signedIn(ADMIN, "password"),
    adminThroughGoogle: () => signedIn(ADMIN, "google.com"),
    passwordUser: () => signedIn(AHMED, "password"),
    signedOut: () => environment.unauthenticatedContext().firestore(),
};

const expectResult = (allowed, action) => (allowed ? assertSucceeds(action) : assertFails(action));
const newRequest = (fields = {}) => ({
    ...CONTENT, uid: AHMED.uid, email: AHMED.email, status: "pending", createdAt: serverTimestamp(), ...fields,
});

beforeAll(async () => {
    environment = await initializeTestEnvironment({
        projectId: "demo-islamopedia-books",
        firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
    });
});

beforeEach(async () => {
    await environment.clearFirestore();
    await environment.withSecurityRulesDisabled(async (context) => {
        for (const status of ["pending", "approved", "done"]) {
            await setDoc(doc(context.firestore(), REQUESTS, status), storedRequest({ status, createdAt: Timestamp.now() }));
        }
    });
});

afterAll(() => environment?.cleanup());

describe("create", () => {
    it.each([
        { description: "a Google user", actor: "ahmed", allowed: true },
        { description: "a password account", actor: "passwordUser", allowed: false },
        { description: "a signed-out visitor", actor: "signedOut", allowed: false },
        { description: "a user in the name of another", actor: "sara", allowed: false },
    ])("by $description is allowed: $allowed", async ({ actor, allowed }) => {
        await expectResult(allowed, setDoc(doc(ACTORS[actor](), REQUESTS, "new"), newRequest()));
    });

    it.each([
        { description: "an empty description", fields: { description: "" } },
        { description: "no known issue title", fields: { issueTitle: "" } },
        { description: "a decimal amount", fields: { amount: 1500.5 } },
    ])("accepts $description", async ({ fields }) => {
        await assertSucceeds(setDoc(doc(ACTORS.ahmed(), REQUESTS, "new"), newRequest(fields)));
    });

    it.each([
        { description: "an empty name", fields: { name: "" } },
        { description: "a name that is too long", fields: { name: "x".repeat(101) } },
        { description: "no pages", fields: { pages: 0 } },
        { description: "part of a page", fields: { pages: 1.5 } },
        { description: "an amount of zero", fields: { amount: 0 } },
        { description: "an amount as text", fields: { amount: "6000" } },
        { description: "an invalid issue number", fields: { issue: 0 } },
        { description: "a description that is too long", fields: { description: "x".repeat(1001) } },
        { description: "a status other than pending", fields: { status: "approved" } },
        { description: "a false email", fields: { email: SARA.email } },
        { description: "a false date", fields: { createdAt: Timestamp.fromMillis(0) } },
        { description: "an unknown field", fields: { extra: true } },
    ])("rejects $description", async ({ fields }) => {
        await assertFails(setDoc(doc(ACTORS.ahmed(), REQUESTS, "new"), newRequest(fields)));
    });

    it.each(Object.keys(CONTENT))("rejects a request without %s", async (field) => {
        const { [field]: _, ...incomplete } = newRequest();
        await assertFails(setDoc(doc(ACTORS.ahmed(), REQUESTS, "new"), incomplete));
    });
});

describe("read", () => {
    it.each([
        { description: "the owner", actor: "ahmed", allowed: true },
        { description: "the admin", actor: "admin", allowed: true },
        { description: "another user", actor: "sara", allowed: false },
        { description: "a password account with the owner's uid", actor: "passwordUser", allowed: false },
        { description: "the admin account through Google", actor: "adminThroughGoogle", allowed: false },
        { description: "a signed-out visitor", actor: "signedOut", allowed: false },
    ])("by $description is allowed: $allowed", async ({ actor, allowed }) => {
        await expectResult(allowed, getDoc(doc(ACTORS[actor](), REQUESTS, "pending")));
    });

    it("lists all requests only for the admin", async () => {
        expect((await assertSucceeds(getDocs(collection(ACTORS.admin(), REQUESTS)))).size).toBe(3);
        await assertFails(getDocs(collection(ACTORS.ahmed(), REQUESTS)));
    });

    it("lists the own requests of a user, but not those of another", async () => {
        const requestsOf = (firestore, { uid }) => getDocs(query(collection(firestore, REQUESTS), where("uid", "==", uid)));
        expect((await assertSucceeds(requestsOf(ACTORS.ahmed(), AHMED))).size).toBe(3);
        await assertFails(requestsOf(ACTORS.sara(), AHMED));
    });
});

describe("edit", () => {
    it.each([
        { description: "the owner of a waiting request", actor: "ahmed", id: "pending", changes: { amount: 7000 }, allowed: true },
        { description: "the owner of an approved request", actor: "ahmed", id: "approved", changes: { amount: 7000 }, allowed: false },
        { description: "the owner of a done request", actor: "ahmed", id: "done", changes: { amount: 7000 }, allowed: false },
        { description: "the owner with an invalid value", actor: "ahmed", id: "pending", changes: { pages: 0 }, allowed: false },
        { description: "the owner who sets the status", actor: "ahmed", id: "pending", changes: { status: "approved" }, allowed: false },
        { description: "the owner who changes the email", actor: "ahmed", id: "pending", changes: { email: SARA.email }, allowed: false },
        { description: "the owner who gives the request away", actor: "ahmed", id: "pending", changes: { uid: SARA.uid }, allowed: false },
        { description: "another user", actor: "sara", id: "pending", changes: { amount: 7000 }, allowed: false },
        { description: "a signed-out visitor", actor: "signedOut", id: "pending", changes: { amount: 7000 }, allowed: false },
        { description: "the admin who changes the amount", actor: "admin", id: "pending", changes: { amount: 7000 }, allowed: false },
    ])("by $description is allowed: $allowed", async ({ actor, id, changes, allowed }) => {
        await expectResult(allowed, updateDoc(doc(ACTORS[actor](), REQUESTS, id), changes));
    });

    it("is possible again after the admin moved a request back", async () => {
        await assertSucceeds(updateDoc(doc(ACTORS.admin(), REQUESTS, "approved"), { status: "pending", approvedAt: null, paidAt: null }));
        await assertSucceeds(updateDoc(doc(ACTORS.ahmed(), REQUESTS, "approved"), { amount: 7000 }));
    });
});

describe("status", () => {
    it.each([
        { description: "approves", id: "pending", changes: { status: "approved", approvedAt: serverTimestamp(), paidAt: null }, allowed: true },
        { description: "marks as done", id: "approved", changes: { status: "done", paidAt: serverTimestamp() }, allowed: true },
        { description: "moves back", id: "done", changes: { status: "approved", paidAt: null }, allowed: true },
        { description: "sets an unknown status", id: "pending", changes: { status: "lost" }, allowed: false },
    ])("when the admin $description, it is allowed: $allowed", async ({ id, changes, allowed }) => {
        await expectResult(allowed, updateDoc(doc(ACTORS.admin(), REQUESTS, id), changes));
    });
});

describe("remove", () => {
    it.each([
        { description: "the owner of a waiting request", actor: "ahmed", id: "pending", allowed: true },
        { description: "the owner of an approved request", actor: "ahmed", id: "approved", allowed: false },
        { description: "the owner of a done request", actor: "ahmed", id: "done", allowed: false },
        { description: "another user", actor: "sara", id: "pending", allowed: false },
        { description: "the admin", actor: "admin", id: "pending", allowed: false },
    ])("by $description is allowed: $allowed", async ({ actor, id, allowed }) => {
        await expectResult(allowed, deleteDoc(doc(ACTORS[actor](), REQUESTS, id)));
    });
});

it("denies every other collection, even to the admin", async () => {
    await assertFails(getDoc(doc(ACTORS.admin(), "other", "x")));
});
