# Payment requests

The page in `static/billing/` is served at <https://islamopedia-books.web.app/billing/>.

The [video guide](./billing-guide.mp4) shows how to create a request and how its status changes. It is kept in `docs/` and not in `static/`, so that it is not deployed and does not use the Firebase download quota.

- **Requesters** sign in with Google and submit requests. They see a table of their own requests and can edit or remove a request until it is approved. Each request stores their Google account email.
- **The admin** opens `/billing/#admin`, signs in with email and password, approves requests and marks them as done after paying. The list can be filtered by status, user, issue and submission date; users and issues are searchable.

Every request refers to an issue of this repository and stores its number and title. The form loads the open issues from the public GitHub API without a token, which works only while the repository is public. Requesters can search them by number or title. If the list cannot be loaded, the form asks for the issue number instead. An issue number entered this way is not checked and has no title, so follow the link in the admin list before approving.

Requests are stored in Firestore, in the collection `paymentRequests`. Access is enforced by `firestore.rules`.

The admin is a single account in Firebase Authentication, which stores and checks the password. The page and the rules identify it by its user UID, which is not a secret.

Billing works only on the live site. Pull request previews share the live database, so the page is turned off there.

## One-time setup

1. In the [Firebase console](https://console.firebase.google.com/project/islamopedia-books):
   - Register a **web app** under Project settings, and link it to the Hosting site. The page reads its configuration from Hosting.
   - Create a **Firestore database** in production mode.
   - Enable **Google** and **Email/Password** under Authentication → Sign-in method.
2. Under Authentication → Users, add the user `billing-admin@islamopedia-books.com`. Use a long, random password, because the sign-in page is public. Use only an address whose mailbox you control: anyone can request a password reset, and the link goes to that mailbox.
3. Copy the UID of that user into `isAdmin()` in `firestore.rules` and `ADMIN_UID` in `static/billing/logic.js`.
4. Deploy the rules. This replaces any Firestore rules that the project already has, so compare them in the console first.

   ```sh
   npx firebase-tools@14.27.0 deploy --only firestore:rules --project islamopedia-books
   ```

5. Merge to `main` to publish the page.

## Change the password

Delete the user in the console and add it again with the new password. It gets a new UID, so repeat steps 3 to 5.

## Run locally

On `localhost` the page always uses the Firebase emulators, never real data. The emulators need Java 21.

```sh
npx firebase-tools@14.27.0 emulators:start --project demo-islamopedia-books
```

Create a local admin with the password `local-admin`, using the UID from `firestore.rules`, then open <http://localhost:5050/billing/>:

```sh
curl -X POST 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-islamopedia-books/accounts' \
  -H 'Authorization: Bearer owner' -H 'Content-Type: application/json' \
  -d '{"localId":"hBKtfLzuPNSycl0eZnvtFy6tVsP2","email":"billing-admin@islamopedia-books.com","password":"local-admin"}'
```

## Tests

The tests are in `tests/billing/` and need Node.js 24.15 or later. The workflow `billing-tests.yml` runs them for every push and pull request that changes the page, the rules or the tests.

```sh
cd tests/billing
npm ci
npm test             # logic and page, with a fake Firebase and GitHub
npm run test:rules   # firestore.rules, in the Firestore emulator (needs Java 21)
```

- `logic.test.js`: search, filters, totals, roles and status changes in `logic.js`.
- `page.test.js`: what requesters and the admin can do on the page.
- `rules.test.js`: who may read, create, edit, remove and approve requests.

The tests do not cover the layout, the Google window or the real Firebase connection. After larger changes, submit and process one request on the live site.
