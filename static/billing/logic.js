// The logic of the billing page that needs neither the page nor Firebase.

export const CURRENCY = "PKR";

// The admin account in Firebase Authentication. The uid must match
// firestore.rules; see docs/billing.md.
export const ADMIN_UID = "hBKtfLzuPNSycl0eZnvtFy6tVsP2";

// A local page always uses the emulators, so it can never touch real requests.
export const isLocal = (hostname) => ["localhost", "127.0.0.1"].includes(hostname);

// Pull request previews (<site>--<channel>.web.app) share the live database, so
// billing stays off there.
export const isPreview = (hostname) => /--.*\.web\.app$/.test(hostname);

export const STATUSES = {
    pending: { label: "Waiting for approval", next: "approved", action: "Approve", toast: "Moved back to waiting for approval." },
    approved: { label: "Approved", previous: "pending", next: "done", action: "Mark as done", toast: "Request approved." },
    done: { label: "Done", previous: "approved", toast: "Request marked as done." },
};

export const money = new Intl.NumberFormat("en", {
    style: "currency", currency: CURRENCY, currencyDisplay: "code",
    minimumFractionDigits: 2, trailingZeroDisplay: "stripIfInteger",
});
export const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

export function roleOf(user) {
    if (user?.uid === ADMIN_UID) return "admin";
    return user?.providerData.some(({ providerId }) => providerId === "google.com") ? "requester" : null;
}

// Ignores case and accents, and treats the Arabic and Urdu forms of the
// same letter as equal, because keyboards differ.
function searchable(text) {
    return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/ه/g, "ہ");
}

export function findIssues(issues, query) {
    const words = searchable(query).replaceAll("#", "").split(/\s+/).filter(Boolean);
    const found = issues.filter(({ number, title }) => {
        const text = searchable(`${number} ${title}`);
        return words.every((word) => text.includes(word));
    });
    // "4" should offer issue 4 before issue 14.
    return found.sort((a, b) => (String(b.number) === words[0]) - (String(a.number) === words[0]));
}

export const issueLabel = ({ number, title }) => `#${number} ${title}`.trim();

export function newestFirst(requests) {
    return [...requests].sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis());
}

export function totalAmount(requests) {
    return requests.reduce((sum, request) => sum + request.amount, 0);
}

// The fields to store when the admin moves a request from one status to another.
export function statusChange(current, target, now) {
    return {
        pending: { status: "pending", approvedAt: null, paidAt: null },
        approved: current === "pending"
            ? { status: "approved", approvedAt: now, paidAt: null }
            : { status: "approved", paidAt: null },
        done: { status: "done", paidAt: now },
    }[target];
}

// Each user and issue that occurs in the requests, as [value, label] pairs.
// Expects the newest request first, because it decides the label.
export function criteriaOptions(requests) {
    const users = new Map();
    const issues = new Map();
    for (const { uid, name, email, issue, issueTitle } of requests) {
        if (!users.has(uid)) users.set(uid, `${name} (${email})`);
        // A title is missing when only the number was entered.
        if (!issues.get(issue)) issues.set(issue, issueTitle);
    }
    return {
        users: [...users].sort((a, b) => a[1].localeCompare(b[1])),
        issues: [...issues].sort((a, b) => b[0] - a[0])
            .map(([number, title]) => [number, issueLabel({ number, title })]),
    };
}

// Empty criteria match everything. Both days count in full, in local time.
export function matchesCriteria(request, { user, issue, from, to }) {
    const submitted = request.createdAt.toDate();
    return (!user || request.uid === user)
        && (!issue || request.issue === Number(issue))
        && (!from || submitted >= new Date(`${from}T00:00:00`))
        && (!to || submitted <= new Date(`${to}T23:59:59.999`));
}
