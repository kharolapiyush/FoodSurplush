# FoodBridge

**Connecting surplus food with people who need it.**

> **Status:** Working prototype. All five core features and the demand-prediction baseline run locally with demo data.

## Screenshots

All screens below come from the running app with its demo data. Names, emails and phone numbers are made up.

**Donor: list food and ask matched NGOs to pick it up**

<table>
  <tr>
    <td width="50%"><img src="screenshots/home.png" alt="FoodBridge home page with live impact numbers and how it works"></td>
    <td width="50%"><img src="screenshots/donor-dashboard.png" alt="Donor dashboard with the form to list surplus food"></td>
  </tr>
  <tr>
    <td align="center">Home page with live impact numbers</td>
    <td align="center">Donor dashboard: list surplus food with safety details</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="screenshots/donor-matches.png" alt="Listing page showing NGOs ranked by match score with Send request buttons"></td>
    <td width="50%"><img src="screenshots/listing-progress.png" alt="Listing page with the progress bar and activity timeline"></td>
  </tr>
  <tr>
    <td align="center">Ranked NGO matches with the reasons for each score, and <b>Send request</b> buttons</td>
    <td align="center">Every donation shows its progress and a timeline of who did what</td>
  </tr>
</table>

**NGO: receive requests and notifications**

<table>
  <tr>
    <td width="50%"><img src="screenshots/ngo-requests.png" alt="NGO dashboard with a pickup request from a donor and Accept and Decline buttons"></td>
    <td width="50%"><img src="screenshots/notifications.png" alt="Notification panel open under the bell icon"></td>
  </tr>
  <tr>
    <td align="center">Pickup requests from donors, with Accept or Decline</td>
    <td align="center">In-app notifications under the bell</td>
  </tr>
</table>

**Volunteer and admin**

<table>
  <tr>
    <td width="50%"><img src="screenshots/volunteer-dashboard.png" alt="Volunteer dashboard with pickup and delivery details"></td>
    <td width="50%"><img src="screenshots/admin-dashboard.png" alt="Admin dashboard with NGO verification table and live donations"></td>
  </tr>
  <tr>
    <td align="center">Volunteer: where to pick up, where to deliver, and status buttons</td>
    <td align="center">Admin: verify NGOs and watch every live donation</td>
  </tr>
</table>

**Impact and AI forecast**

<table>
  <tr>
    <td width="50%"><img src="screenshots/impact.png" alt="Impact page with meals rescued and a weekly chart"></td>
    <td width="50%"><img src="screenshots/ai-insights.png" alt="AI insights page with backtest results and surplus hotspots for the next 7 days"></td>
  </tr>
  <tr>
    <td align="center">Impact: meals rescued, collection rate and food not collected</td>
    <td align="center">AI forecast of surplus hotspots, with its backtest against baselines</td>
  </tr>
</table>

<table>
  <tr>
    <td width="30%"><img src="screenshots/mobile-ngo.png" alt="NGO dashboard on a phone showing a pickup request"></td>
    <td width="70%">
      <b>Mobile layout.</b> The app adapts to phones, so an NGO coordinator or volunteer can respond on the move.
    </td>
  </tr>
</table>

## Problem

Edible food from weddings, canteens, cafés, restaurants and other events is often thrown away, while many people go to sleep hungry. FoodBridge aims to connect food providers with people and organizations who can get this surplus food safely to those who need it.

## Who it is for

| Role | What they do on FoodBridge |
| --- | --- |
| **Donors**: restaurants, cafés, canteens, wedding organizers, individuals | List surplus food that is available for pickup |
| **Verified organizations**: NGOs, shelters, community groups | Receive matched donations and distribute meals in their service areas |
| **Volunteers** | Pick up food and deliver it |

## Core features

1. **Food donation listing.** Donors list surplus food with its quantity, food type, preparation time, pickup location and collection deadline.
2. **Verified NGO and recipient network.** Verified NGOs, shelters and community organizations register, give their service areas and say how many meals they can distribute.
3. **Smart food matching.** Available food is matched with suitable nearby organizations based on location, quantity, food requirements and pickup deadline.
4. **Pickup and delivery coordination.** Donors, NGOs and volunteers coordinate collection, assign a pickup, and track whether the food has been collected and delivered.
5. **Food safety and impact tracking.** Listings record basic food-handling details and time limits. The platform flags incomplete safety information and records meals rescued, donations completed and food not collected.

### AI feature: surplus food demand prediction

Using past donation and collection records, a model estimates **where and when surplus food is likely to become available** and **which registered organizations are likely to need it**. These estimates help prioritize matches and reduce delays or missed pickups.

Predictions support coordination only. They never replace human checks of food quality or safety.

## How it works

```
Donor lists food ──► Matching (location, quantity, needs, deadline) ──► NGO accepts
                                ▲                                          │
                     Demand prediction                                     ▼
                     (past records)                       Volunteer assigned for pickup
                                                                           │
                                                                           ▼
                                                  Collected ──► Delivered ──► Impact recorded
```

## Food safety disclaimer

FoodBridge **does not certify food as safe**. It only records the handling details and time limits that donors enter. Donors, organizations and volunteers are responsible for following the food-safety practices that apply to them.

## Tech stack

| Part | Choice | Why |
| --- | --- | --- |
| Backend | Node.js 22.5+ and Express | One language across the stack; small and easy to read |
| Database | SQLite through Node's built-in `node:sqlite` | No database server to install; one file on disk |
| Frontend | React and Vite | Separate dashboards per role; fast development server |
| Auth | scrypt password hashes and random session tokens | No extra libraries; tokens stored server-side so they can be revoked |

## Getting started

You need **Node.js 22.5 or newer** (for the built-in SQLite module).

```bash
npm run install:all   # install root, backend and frontend packages
npm run dev           # API on http://localhost:4000, web app on http://localhost:5173
```

Open http://localhost:5173. The database fills itself with demo data the first time the API starts.
Every demo account uses the password `demo1234`:

| Role | Email |
| --- | --- |
| Donor | banquet@foodbridge.test, cafe@foodbridge.test, canteen@foodbridge.test |
| NGO (verified) | roti@foodbridge.test, kitchen@foodbridge.test, hands@foodbridge.test |
| NGO (pending verification) | hope@foodbridge.test |
| Volunteer | volunteer@foodbridge.test, neha@foodbridge.test |
| Admin | admin@foodbridge.test |

Other commands: `npm test` (backend unit tests), `npm run seed` (reset to fresh demo data), `npm run build` then `npm start` (the API serves the built frontend on port 4000).

To watch the roles connect, open two browser windows (one normal, one private), log in as a donor in one and an NGO in the other, and list some food. It appears on the NGO's dashboard within a few seconds.

## How the main parts work

**Matching** (`backend/src/matching.js`). An organization is eligible only if it is verified, accepts the food type, covers the pickup point within its service radius, has capacity left today, and can reach the donor before the deadline. Eligible organizations are ranked by a score:
40% distance + 30% capacity fit + 20% time margin + 10% recent need. Every match shows its reasons, and ineligible organizations show why they were left out.

**Pickup requests and notifications.** On a listing's match list, the donor can send a pickup request to one matched NGO or to all of them, with an optional message. Each NGO gets an in-app notification (the bell in the top bar) and sees the request in its "Pickup requests" inbox, where it can accept or decline with a reason. The first NGO to accept gets the food; other pending requests close automatically and those NGOs are told no action is needed. The donor, NGO and volunteers are also notified when a volunteer is assigned, the food is collected or delivered, or the deadline passes.

**Food safety** (`backend/src/safety.js`). Listings are flagged when preparation time, storage, packing, allergens or hygiene confirmation is missing, or when food is held unrefrigerated for more than 6 hours (a platform heuristic, not a legal standard).

**Demand prediction** (`backend/src/prediction.js`). A recency-weighted seasonal average per locality × weekday × time slot over the last 8 weeks estimates expected surplus and the chance of a donation. Each organization's need score is its recent capacity use. The model is backtested on the most recent week against two baselines. On the demo data it beats the overall average but only ties "same as last week", which is the bar for any future ML model.

**Demo data** (`backend/src/seed.js`). The 10 weeks of history are **synthetic**, generated from simple weekly patterns so the prediction feature has data to learn from. They are not real records.

## Repository structure

```
FoodBridge/
├── backend/
│   ├── src/
│   │   ├── server.js      # Express routes
│   │   ├── db.js          # SQLite schema
│   │   ├── auth.js        # password hashing, sessions, role checks
│   │   ├── matching.js    # eligibility rules and match score
│   │   ├── prediction.js  # forecast, need scores, backtest
│   │   ├── safety.js      # food-handling flags
│   │   ├── geo.js         # Dehradun localities, distance, travel time
│   │   └── seed.js        # demo accounts and synthetic history
│   └── test/              # unit tests (node --test)
├── frontend/
│   └── src/
│       ├── pages/         # landing, auth, donor/NGO/volunteer/admin dashboards, listing, impact, insights
│       ├── components.jsx
│       └── api.js, auth.jsx, util.js
├── screenshots/           # README images
└── package.json           # scripts that run both halves
```

## Known limitations

- Locations come from a fixed list of Dehradun localities with approximate coordinates. There is no map or address geocoding yet.
- An NGO claims a whole listing; splitting one donation between organizations is not supported.
- Notifications are in-app only and arrive by polling every few seconds. An NGO that does not have the site open will not see them; SMS, WhatsApp or email alerts would need a paid messaging provider.
- Verification is a manual admin check; documents are not uploaded or validated.
- The prediction model has only been evaluated on synthetic data.

## Roadmap

- [x] Donor and organization registration, with admin verification for NGOs
- [x] Food donation listing with safety fields and deadlines
- [x] Rule-based matching by distance, capacity, deadline and need
- [x] Pickup assignment and status tracking
- [x] Impact dashboard (meals rescued, donations completed, food not collected)
- [x] Baseline demand prediction with backtesting
- [ ] Map view and real address geocoding
- [x] Donor-to-NGO pickup requests with in-app notifications
- [ ] Partial claims and SMS/WhatsApp/email notifications
- [ ] Pilot with a real NGO to collect real data, then compare an ML model against the baseline

## Why it matters

FoodBridge brings donors, verified organizations and volunteers onto one platform, so surplus food becomes a meal for someone instead of waste. The goal is food redistribution that is faster, more organized and more accountable.
