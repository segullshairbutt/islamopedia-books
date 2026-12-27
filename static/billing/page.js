// The page code of the billing page. Rules and calculations are in logic.js;
// tests are in tests/billing.
import {
    CURRENCY, STATUSES, criteriaOptions, dateFormat, findIssues, findUsers, isPreview, issueByNumber,
    issueLabel, matchesCriteria, money, newestFirst, roleOf, statusChange, totalAmount,
} from "./logic.js";
import { createCombobox } from "./combobox.js";
import { getFirebase } from "./firebase.js";

// Each request refers to an issue of this public repository.
const REPOSITORY = "segullshairbutt/islamopedia-books";

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

let toastTimer;
function showToast(text) {
    $("toast").textContent = text;
    $("toast").classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("visible"), 4000);
}

function setMessage(id, text, isError = false) {
    $(id).textContent = text;
    $(id).classList.toggle("error", isError);
}

// --- Request form ---

$("currency").textContent = CURRENCY;

async function fetchOpenIssues() {
    const issues = [];
    for (let page = 1; ; page++) {
        const response = await fetch(
            `https://api.github.com/repos/${REPOSITORY}/issues?state=open&per_page=100&page=${page}`,
            { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error(`GitHub answered with status ${response.status}.`);
        const items = await response.json();
        // GitHub lists pull requests as issues too.
        issues.push(...items.filter((item) => !item.pull_request));
        if (items.length < 100) return issues;
    }
}

let issuesRequested = false;
let issues = [];

async function loadIssues() {
    if (issuesRequested) return;
    issuesRequested = true;
    try {
        issues = await fetchOpenIssues();
        $("issueSearch").placeholder = issues.length ? "Search by number or title" : "There are no open issues";
        issueSearch.refresh();
    } catch (error) {
        // GitHub allows 60 requests per hour and address without a token.
        console.error(error);
        $("issueSearchField").hidden = true;
        $("issueSearch").disabled = true;
        $("issueNumberField").hidden = false;
        $("issueNumber").disabled = false;
        if (issueSearch.selected) $("issueNumber").value = issueSearch.selected.number;
    }
}

const issueOption = ({ number, title }) => [
    el("span", { className: "number", textContent: `#${number}` }),
    el("bdi", { textContent: title }),
];

const issueSearch = createCombobox("issueSearch", {
    find: (query) => findIssues(issues, query),
    toLabel: issueLabel,
    toOption: issueOption,
    emptyText: () => issues.length ? "No open issue matches your search." : $("issueSearch").placeholder,
    onChange: updateIssueValidity,
    onLeave: (query) => issueByNumber(issues, query),
});

function selectIssue(issue) {
    issueSearch.select(issue);
    updateIssueValidity();
}

function updateIssueValidity() {
    $("issueSearch").setCustomValidity(issueSearch.selected ? "" : "Choose an issue from the list.");
}

updateIssueValidity();

$("requestForm").addEventListener("reset", () => selectIssue(null));

// Without the list, the title is known only for the issue being edited.
function chosenIssue() {
    if ($("issueSearch").disabled) {
        const issue = Number($("issueNumber").value);
        return { issue, issueTitle: editing?.issue === issue ? editing.issueTitle : "" };
    }
    const { number, title } = issueSearch.selected;
    return { issue: number, issueTitle: title };
}

$("issuesLink").href = `https://github.com/${REPOSITORY}/issues`;

function issueLink({ issue, issueTitle }) {
    return el("a", {
        href: `https://github.com/${REPOSITORY}/issues/${issue}`,
        target: "_blank", rel: "noopener", dir: "auto",
        textContent: issueTitle ? `#${issue} ${issueTitle}` : `Issue #${issue}`,
    });
}

// The request that the form changes, or null when it creates a new one.
let editing = null;

function startEditing(request) {
    editing = request;
    $("name").value = request.name;
    selectIssue({ number: request.issue, title: request.issueTitle });
    $("issueNumber").value = request.issue;
    $("pages").value = request.pages;
    $("amount").value = request.amount;
    $("description").value = request.description;
    updateFormMode();
    $("formTitle").focus();
    $("formTitle").scrollIntoView({ block: "start" });
}

// Empties the form, but keeps the name for the next request.
function clearForm() {
    const name = $("name").value;
    editing = null;
    $("requestForm").reset();
    $("name").value = name;
    updateFormMode();
}

function updateFormMode() {
    $("formTitle").textContent = editing ? "Edit your request" : "Request a payment";
    $("submitButton").textContent = editing ? "Save changes" : "Submit request";
    $("cancelEditButton").hidden = !editing;
    setMessage("formMessage", "");
    renderOwnRequests();
}

function focusOwnRequests() {
    $("ownTitle").focus();
    $("ownTitle").scrollIntoView({ block: "start" });
}

$("cancelEditButton").addEventListener("click", () => {
    clearForm();
    focusOwnRequests();
});

$("requestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const target = editing;
    const content = {
        name: $("name").value.trim(),
        ...chosenIssue(),
        pages: Number($("pages").value),
        amount: Number($("amount").value),
        description: $("description").value.trim(),
    };

    isSaving = true;
    $("submitButton").disabled = $("cancelEditButton").disabled = true;
    renderOwnRequests();
    setMessage("formMessage", target ? "Saving…" : "Submitting…");
    // Firestore keeps retrying while offline, so say why it takes long.
    const slow = setTimeout(() => {
        setMessage("formMessage", "The connection is slow. Keep this page open; the request is sent as soon as possible.");
    }, 8000);

    try {
        const { store, db, authentication } = await getFirebase();
        if (target) {
            await store.updateDoc(store.doc(db, "paymentRequests", target.id), content);
        } else {
            const { uid, email } = authentication.currentUser;
            await store.addDoc(store.collection(db, "paymentRequests"), {
                ...content, uid, email, status: "pending", createdAt: store.serverTimestamp(),
            });
        }
        clearForm();
        showToast(target ? "Changes saved." : "Request submitted.");
        focusOwnRequests();
    } catch (error) {
        console.error(error);
        setMessage("formMessage", target
            ? "The changes were not saved. The request may already be approved; otherwise, check your connection and try again."
            : "The request was not submitted. Check your connection and try again.", true);
    } finally {
        clearTimeout(slow);
        isSaving = false;
        $("submitButton").disabled = $("cancelEditButton").disabled = false;
        renderOwnRequests();
    }
});

// --- Requester's own requests ---

// Editing and removing wait while the form is being saved.
let isSaving = false;

function renderOwnRequests() {
    const own = requests ?? [];
    $("ownTable").hidden = !own.length;
    $("ownRequests").replaceChildren(...own.map(ownRow));
    setMessage("ownMessage", !requests ? "Loading requests…" : own.length ? "" : "You have not created any requests yet.");
}

function ownRow(request) {
    const issue = el("td", {}, issueLink(request));
    if (request.description) issue.append(el("p", { dir: "auto", textContent: request.description }));

    const actions = el("td", { className: "row-actions" });
    if (request.status === "pending") {
        for (const [label, onclick] of [["Edit", () => startEditing(request)], ["Remove", () => removeRequest(request)]]) {
            const button = el("button", { type: "button", className: "link", textContent: label, disabled: isSaving, onclick });
            button.setAttribute("aria-label", `${label} request for issue #${request.issue}, ${money.format(request.amount)}`);
            actions.append(button);
        }
    }

    const { label } = STATUSES[request.status];
    return el("tr", { className: request.id === editing?.id ? "editing" : "" },
        issue,
        el("td", { className: "numeric", textContent: request.pages.toLocaleString("en") }),
        el("td", { className: "numeric", textContent: money.format(request.amount) }),
        el("td", { className: "date", textContent: dateFormat.format(request.createdAt.toDate()) }),
        el("td", {}, el("span", { className: `badge ${request.status}`, textContent: label })),
        actions);
}

async function removeRequest(request) {
    if (!confirm(`Remove your request for issue #${request.issue} (${money.format(request.amount)})? This cannot be undone.`)) return;
    if (editing?.id === request.id) clearForm();
    try {
        const { store, db } = await getFirebase();
        // The table updates at once and reverts by itself if this fails.
        const removed = store.deleteDoc(store.doc(db, "paymentRequests", request.id));
        $("ownTitle").focus({ preventScroll: true });
        await removed;
        showToast("Request removed.");
    } catch (error) {
        console.error(error);
        showToast("The request was not removed. It may already be approved.");
    }
}

// Stop editing when the admin approves the request in the meantime.
function checkEditing() {
    if (!editing || isSaving) return;
    if (requests.some(({ id, status }) => id === editing.id && status === "pending")) return;
    clearForm();
    showToast("This request can no longer be edited.");
}

// --- Sign-in ---

let stopRequests;
let requests = null;

// undefined while unknown, null when signed out, "requester" or "admin".
let role;

async function watchSignIn() {
    const { auth, authentication } = await getFirebase();
    auth.onAuthStateChanged(authentication, (user) => {
        const wasSignedOut = role === null;
        role = roleOf(user);

        // Leave nothing of the previous user behind.
        stopRequests?.();
        stopRequests = undefined;
        requests = null;
        $("name").value = "";
        clearForm();

        if (role) watchRequests(user.uid);
        if (role === "requester") {
            $("accountEmail").textContent = user.email;
            $("name").value = user.displayName ?? "";
            loadIssues();
        }
        filter = "pending";
        clearCriteria();
        updateCriteria();
        renderRequests();
        showView();
        if (wasSignedOut && role) $(role === "admin" ? "adminTitle" : "formTitle").focus();
    });
}

$("googleButton").addEventListener("click", async () => {
    $("googleButton").disabled = true;
    setMessage("googleMessage", "Continue in the Google window.");
    try {
        const { auth, authentication } = await getFirebase();
        await auth.signInWithPopup(authentication, new auth.GoogleAuthProvider());
        setMessage("googleMessage", "");
    } catch (error) {
        console.error(error);
        const cancelled = ["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error.code);
        setMessage("googleMessage", cancelled ? "" : googleError(error.code), true);
    } finally {
        $("googleButton").disabled = false;
    }
});

function googleError(code) {
    if (code === "auth/popup-blocked") return "Your browser blocked the Google window. Allow pop-ups for this page and try again.";
    return "Sign-in failed. Check your connection and try again.";
}

async function signOut() {
    const { auth, authentication } = await getFirebase();
    await auth.signOut(authentication);
}

$("logoutButton").addEventListener("click", signOut);
$("requesterLogoutButton").addEventListener("click", signOut);

// --- Admin ---

let filter = "pending";

// The admin follows all requests, a requester only their own.
async function watchRequests(uid) {
    const { store, db } = await getFirebase();
    stopRequests?.();
    const all = store.collection(db, "paymentRequests");
    const isAdmin = role === "admin";
    const query = isAdmin ? all : store.query(all, store.where("uid", "==", uid));
    const render = isAdmin ? () => { updateCriteria(); renderRequests(); } : renderOwnRequests;
    stopRequests = store.onSnapshot(query, (snapshot) => {
        // Sorted here, because sorting in the query would need an index.
        requests = newestFirst(snapshot.docs
            .map((doc) => ({ id: doc.id, ...doc.data({ serverTimestamps: "estimate" }) })));
        render();
        checkEditing();
    }, (error) => {
        console.error(error);
        if (!role) return;
        requests = null;
        render();
        setMessage(isAdmin ? "listMessage" : "ownMessage", "The requests could not be loaded. Reload the page to try again.", true);
    });
}

$("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("loginButton").disabled = true;
    setMessage("loginMessage", "Signing in…");
    try {
        const { auth, authentication } = await getFirebase();
        // Signed out when the tab closes.
        await auth.setPersistence(authentication, auth.browserSessionPersistence);
        const { user } = await auth.signInWithEmailAndPassword(authentication, $("email").value, $("password").value);
        if (roleOf(user) !== "admin") {
            await signOut();
            throw Object.assign(new Error("Not the admin account"), { code: "billing/not-admin" });
        }
        $("loginForm").reset();
        setMessage("loginMessage", "");
    } catch (error) {
        console.error(error);
        setMessage("loginMessage", loginError(error.code), true);
        $("password").select();
    } finally {
        $("loginButton").disabled = false;
    }
});

function loginError(code) {
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(code)) {
        return "The email or password is not correct.";
    }
    if (code === "billing/not-admin") return "This account is not the billing admin.";
    if (code === "auth/too-many-requests") return "Too many attempts. Wait a few minutes and try again.";
    return "Sign-in failed. Check your connection and try again.";
}

let options = criteriaOptions([]);

const userFilter = createCombobox("filterUser", {
    find: (query) => findUsers(options.users, query),
    toLabel: ({ name, email }) => `${name} (${email})`,
    toOption: ({ name, email }) => [el("span", { className: "person" }, el("bdi", { textContent: name }), el("span", { textContent: email }))],
    emptyText: () => "No user matches your search.",
    onChange: renderRequests,
});

const issueFilter = createCombobox("filterIssue", {
    find: (query) => findIssues(options.issues, query),
    toLabel: issueLabel,
    toOption: issueOption,
    emptyText: () => "No issue matches your search.",
    onChange: renderRequests,
    onLeave: (query) => issueByNumber(options.issues, query),
});

// Text without a selection does not filter, so do not leave it in the field.
for (const [id, filterField] of [["filterUser", userFilter], ["filterIssue", issueFilter]]) {
    $(id).addEventListener("blur", () => { if (!filterField.selected) $(id).value = ""; });
}

$("filterFrom").addEventListener("change", renderRequests);
$("filterTo").addEventListener("change", renderRequests);

const currentCriteria = () => ({
    user: userFilter.selected?.uid, issue: issueFilter.selected?.number,
    from: $("filterFrom").value, to: $("filterTo").value,
});

function clearCriteria() {
    userFilter.select(null);
    issueFilter.select(null);
    ["filterUser", "filterIssue", "filterFrom", "filterTo"].forEach((id) => { $(id).value = ""; });
}

$("clearFilters").addEventListener("click", () => {
    clearCriteria();
    renderRequests();
    $("filterUser").focus();
});

// Offers the users and issues of the current requests, and keeps the current
// choice while it still exists.
function updateCriteria() {
    options = criteriaOptions(requests ?? []);
    const { user, issue } = currentCriteria();
    const keep = (id, filterField, item) => {
        if (!filterField.selected) return filterField.refresh();
        filterField.select(item ?? null);
        if (!item) $(id).value = "";
        filterField.refresh();
    };
    keep("filterUser", userFilter, options.users.find(({ uid }) => uid === user));
    keep("filterIssue", issueFilter, options.issues.find(({ number }) => number === issue));
}

function renderRequests() {
    const criteria = currentCriteria();
    const hasCriteria = Object.values(criteria).some(Boolean);
    $("clearFilters").hidden = !hasCriteria;
    $("filterFrom").max = $("filterTo").value;
    $("filterTo").min = $("filterFrom").value;

    const all = (requests ?? []).filter((request) => matchesCriteria(request, criteria));
    const tabs = [["pending", "Waiting"], ["approved", "Approved"], ["done", "Done"], ["all", "All"]];
    const matching = (key) => all.filter((request) => key === "all" || request.status === key);

    // Update in place, so that keyboard focus stays on the filter.
    if (!$("filters").children.length) {
        $("filters").append(...tabs.map(([key]) => el("button", {
            type: "button",
            onclick: () => { filter = key; renderRequests(); },
        }, el("span"), el("span", { className: "sum" }))));
    }
    tabs.forEach(([key, label], index) => {
        const button = $("filters").children[index];
        const items = matching(key);
        button.setAttribute("aria-pressed", String(key === filter));
        button.children[0].textContent = requests ? `${label} (${items.length})` : label;
        button.children[1].textContent = requests
            ? money.format(totalAmount(items)) : "…";
    });

    const visible = matching(filter);
    $("requests").replaceChildren(...visible.map(requestRow));
    const empty = {
        pending: "No requests are waiting for approval.",
        approved: "No approved requests are waiting for payment.",
        done: "No requests are done yet.",
        all: "No requests yet.",
    }[filter];
    setMessage("listMessage", !requests ? "Loading requests…" : visible.length ? "" : hasCriteria ? "No requests match these filters." : empty);
}

function requestRow(request) {
    const status = STATUSES[request.status];
    const dates = [["Submitted", request.createdAt], ["Approved", request.approvedAt], ["Done", request.paidAt]]
        .filter(([, date]) => date)
        .map(([label, date]) => `${label} ${dateFormat.format(date.toDate())}`);

    const who = el("p", { className: "who" }, el("bdi", { textContent: request.name }));
    if (filter === "all") who.append(el("span", { className: `badge ${request.status}`, textContent: status.label }));

    const info = el("div", {},
        who,
        el("p", {},
            el("bdi", {}, issueLink(request)),
            ` · ${request.pages.toLocaleString("en")} ${request.pages === 1 ? "page" : "pages"}`),
        el("p", { className: "meta", textContent: [request.email, ...dates].join(" · ") }));
    if (request.description) {
        info.append(el("p", { className: "note", dir: "auto", textContent: request.description }));
    }

    const actions = el("div", { className: "actions" });
    const addAction = (label, className, target) => {
        const button = el("button", {
            type: "button", className, textContent: label,
            onclick: () => setStatus(request, target),
        });
        button.setAttribute("aria-label", `${label}: ${request.name}, ${money.format(request.amount)}`);
        actions.append(button);
    };
    if (status.previous) addAction("Move back", "secondary", status.previous);
    if (status.next) addAction(status.action, "primary", status.next);

    return el("li", { className: "request" }, info,
        el("div", {}, el("p", { className: "amount", textContent: money.format(request.amount) }), actions));
}

async function setStatus(request, target) {
    const { store, db } = await getFirebase();
    try {
        // The list updates at once and reverts by itself if this fails.
        const saved = store.updateDoc(store.doc(db, "paymentRequests", request.id), statusChange(request.status, target, store.serverTimestamp()));
        $("adminTitle").focus({ preventScroll: true });
        await saved;
        showToast(STATUSES[target].toast);
    } catch (error) {
        console.error(error);
        showToast("The change was not saved. Try again.");
    }
}

// --- Views ---

// The admin always sees the admin controls. For everyone else, #admin
// opens the admin sign-in.
function currentView() {
    if (isPreview(location.hostname)) return "previewView";
    if (role === undefined) return "loadingView";
    if (role === "admin") return "adminView";
    if (location.hash === "#admin") return "loginView";
    if (role === null) return "signInView";
    return "formView";
}

function showView() {
    const current = currentView();
    document.querySelectorAll("main > section").forEach((view) => { view.hidden = view.id !== current; });
    $("modeLink").hidden = ["previewView", "loadingView", "adminView"].includes(current);
    $("modeLink").textContent = current === "loginView" ? "Request a payment" : "Admin";
    $("modeLink").href = current === "loginView" ? "#" : "#admin";
}

window.addEventListener("hashchange", showView);
showView();
if (!isPreview(location.hostname)) {
    watchSignIn().catch((error) => {
        console.error(error);
        setMessage("loadingMessage", "The page could not connect. Check your connection and reload the page.", true);
    });
}
