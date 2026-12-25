# FoodBridge

**Connecting surplus food with people who need it.**

> **Status:** Early stage. The repository has `frontend/` and `backend/` folders set up; the features below are the planned scope and are not built yet.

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

## Repository structure

```
FoodSurplush/
├── frontend/   # Web client (planned)
├── backend/    # API, matching and prediction services (planned)
└── README.md
```

## Getting started

Setup instructions will be added once the tech stack is chosen and the first code is pushed to `frontend/` and `backend/`.

## Roadmap

- [ ] Donor and organization registration, with verification for NGOs
- [ ] Food donation listing with safety fields and deadlines
- [ ] Rule-based matching by distance, quantity and deadline
- [ ] Pickup assignment and status tracking
- [ ] Impact dashboard (meals rescued, donations completed, food not collected)
- [ ] Demand prediction model trained on past donation and collection records

## Why it matters

FoodBridge brings donors, verified organizations and volunteers onto one platform, so surplus food becomes a meal for someone instead of waste. The goal is food redistribution that is faster, more organized and more accountable.
