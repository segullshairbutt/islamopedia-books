import { ADMIN, AHMED, timestamp } from "./fixtures.js";

// An in-memory replacement for getFirebase() in static/billing/firebase.js, with only
// the functions that the page uses. It does not apply the Firestore rules.
export function createFakeFirebase(initial = []) {
    const documents = new Map(initial.map(({ id, ...data }) => [id, data]));
    const authentication = { currentUser: null };
    let onUser;
    let listener;
    let nextId = 1;

    const fake = {
        documents,
        // Set to an error to make the next write or Google sign-in fail.
        failure: null,
        signIn(user) {
            authentication.currentUser = user;
            onUser(user);
        },
        // Changes a document as if another person had done it.
        change(id, data) {
            Object.assign(documents.get(id), data);
            emit();
        },
    };

    function emit() {
        listener?.next({
            docs: [...documents]
                .filter(([, data]) => !listener.uid || data.uid === listener.uid)
                .map(([id, data]) => ({ id, data: () => ({ ...data }) })),
        });
    }

    function failIfAsked() {
        const { failure } = fake;
        fake.failure = null;
        if (failure) throw failure;
    }

    async function write(change) {
        failIfAsked();
        change();
        emit();
    }

    const auth = {
        browserSessionPersistence: "session",
        GoogleAuthProvider: class {},
        setPersistence: async () => {},
        onAuthStateChanged: (_, callback) => {
            onUser = callback;
            callback(null);
        },
        signInWithPopup: async () => {
            failIfAsked();
            fake.signIn(AHMED);
        },
        signInWithEmailAndPassword: async (_, email, password) => {
            if (password !== "correct") throw Object.assign(new Error("Rejected"), { code: "auth/invalid-credential" });
            const user = email === ADMIN.email ? ADMIN : { ...ADMIN, uid: "someone-else", email };
            fake.signIn(user);
            return { user };
        },
        signOut: async () => fake.signIn(null),
    };

    const store = {
        collection: () => ({}),
        where: (field, operator, value) => ({ [field]: value }),
        query: (_, condition) => condition,
        doc: (_db, _collection, id) => id,
        serverTimestamp: () => timestamp(Date.now()),
        addDoc: (_, data) => write(() => documents.set(`new-${nextId++}`, data)),
        updateDoc: (id, data) => write(() => Object.assign(documents.get(id), data)),
        deleteDoc: (id) => write(() => documents.delete(id)),
        onSnapshot: (query, next) => {
            listener = { uid: query.uid, next };
            emit();
            return () => { listener = undefined; };
        },
    };

    fake.connection = { auth, store, authentication, db: {} };
    return fake;
}
