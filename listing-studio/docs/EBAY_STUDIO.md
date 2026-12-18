# eBay Studio

The optional /hub page links to the original Depop workspace at / and the independent eBay workflow. The authenticated eBay workspace is `/ebay.html`. It reads Main Inventory and the Drive photo source directly but writes only `ebay_catalogue`, `ebay_drafts`, `ebay_exports`, and `ebay_analysis_locks`. Depop approvals, copy, price and export status are not changed by any eBay endpoint. A Depop-exported SKU may have an eBay draft; an item marked sold or out of stock is excluded.

## Owner-approved defaults

| Inventory grade | eBay condition | Numeric ID |
| --- | --- | --- |
| N | New with tags | 1000 |
| A | Pre-owned - Excellent | 2990 |
| AB | Pre-owned - Good | 3000 |
| B | Pre-owned - Fair | 3010 |

These mappings were confirmed by the owner on December 4, 2026. A means like new with little/no wear; AB means some signs of wear; B means visible flaws/heavy wear. Internal grades never appear automatically in buyer copy. The owner can override the eBay condition. Check category-specific eligibility, particularly custom/accessory categories.

Price starts from the Catalogue's `YOUR PRICE`, removing currency formatting but adding no markup. Missing/invalid prices stay blank with a warning; neither RRP nor the Depop listing price is substituted. The owner reconfirmed blank missing prices on December 4; no 20% markup or sale strategy is enabled. Free shipping is on by default and appears in the HTML shipping tile, per owner instruction. The seller must select the corresponding free-shipping policy in Seller Hub; description text does not configure a shipping service.

## Workflow and limits

1. Choose **Refresh Main Inventory** before each batch. The read-only Studio account reads the configured Catalogue’s Main Inventory A–N range. If the Sheets API returns 403, the worker tries the first tab via Drive CSV export and validates the inventory headers. A complete CSV upload is also available. Refresh creates an eBay-only table on first use and atomically replaces its single snapshot (1.8 MB limit). A failed refresh keeps the previous snapshot. Until first refresh the page invites the seller to load the catalogue. The eBay page never reads the Depop items table. Sign-in from /ebay returns to /ebay. Refresh does not write back to Sheets, change Depop, or remove drafts. Rows without item names are ignored. Only SKUs present in the active snapshot appear. Unsure stock is flagged. Sold rows, including SOLD!, cannot be exported.
2. Select SKUs, then reuse the saved eBay photo selection or load matching Drive folders. eBay retains its own photo order. Duplicate folders and unsupported/too-many images receive actionable errors. Choose Drive photos lets you pick 1–8 images from folders of up to 64 supported images. Files and originals are never removed. Check the selection for repeated views.
3. Generate one listing per API request using `OPENAI_EBAY_MODEL`, falling back to the existing `OPENAI_MODEL`. No model change or secret is required. Calls use the existing Responses API and strict structured output. Normal generation reuses saved generated drafts; only the explicit replacement action regenerates. Saved source changes and photo changes produce review warnings. Separate analysis locks prevent concurrent eBay calls for a SKU. Revision checks prevent overwriting edits made during generation.
4. Review/edit title, price, condition, category, body, condition notes, suggested specifics and gallery order. Title length is visible and warned above 80 characters; identifiers are not silently truncated. The generated copy is escaped into the historical CSV's branded HTML. The visual template is fixed; editable fields are text rather than executable HTML. Preview uses an iframe without script or same-origin sandbox permissions. Only the eBay page permits the template's inline styles and original hosted logo.
5. Save or approve, advancing through the selected inventory. Approval is a review state and can be saved with missing fields. It does not publish. Unsaved edits are saved before navigation, generation, photo loading or export; a save error keeps the edited form intact.
6. Export any available selection in files of 100. Each row uses `Draft` and `FixedPrice`, preserving all 11 supplied headers and their order, plus the four metadata rows. The old final CSV's short comment row is normalized to the blank template's 11 cells. Missing/invalid optional values never prevent a CSV download; a missing category can still cause eBay to reject that row. Invalid numeric fields and non-Studio photo URLs are left blank and warned. The first file downloads automatically; links remain for every file.
7. Each successful export is recorded separately and can be downloaded again. Failure to record history does not discard the CSV response. Neither approval nor CSV history means eBay created a draft or published a listing.

The supplied 11-column draft template has no item-specific, shipping, payment, return-policy or location fields. Suggested specifics remain editable review data, and **are not exported as extra untested columns**. Complete them in Seller Hub. A later category-specific template may automate those fields after a successful pilot.

## Inventory, copy and category review

The v5 prompt uses the original AtlantaJake writing rules, seller grade corrections, SKU-isolated photo evidence and Depop’s seller title facts. Product-specific guidance prioritizes label codes, graphics, condition, measurements and construction. The model only receives relevant source fields. Price, storage, availability and contact details in administrative columns are excluded. Confirm the action in review when free text contradicts the label. Review flags and evidence stay out of buyer HTML.

The US category list includes 76 choices. All 11 observed Main Inventory labels route through item and department rules. Shirts may include polos, button shirts or tees. Pants may include jeans or shorts. Accessories range from eyewear to luggage. Adult items default to Men’s per the owner unless there is contrary evidence. Unknown item types, unisex items without a neutral destination, lots and ambiguous jewelry need review. Non-apparel neutral categories use generic new or used codes with grade details in copy. Check eligibility in Seller Hub. Saved category overrides are retained. Category IDs are suggestions, not an online taxonomy lookup. The manual ID field is still supported.

A December 17 offline check covered 1,074 named inventory records. 899 received provisional categories before photographs. Of 313 historical export SKUs, 228 matched the old ID, 41 had different suggestions and 44 needed further evidence. These are coverage counts, not accuracy or acceptance rates. The original generator JavaScript was unavailable. The project spec, master prompts, original CSV and HTML informed this revision.

The tests mock Google and model responses. Before a large rollout, run a small cross-category generation and inspect the real output, photo order, condition, item specifics and Seller Hub import. See [Best Match](https://www.ebay.com/help/selling/listings/listing-tips/best-match-search-results?id=4166) and [item specifics](https://www.ebay.com/sellercenter/listings/item-specifics). The draft template does not transmit the suggested specifics. Copy them from review and complete the marketplace fields before publishing.

## December 17 trial

Three live, unapproved drafts across outerwear, a graphic tee and headwear were generated with 15 Drive photos. Categories, grades, prices and photo counts matched the sheet and selection. The first pass omitted a season, confused a graphic name with its maker, and interpreted stitching as possible damage. After manual editing, the three-row download passed the supplied template and gallery checks. No marketplace upload was performed. The follow-up adds private term and condition checks, distinguishes one-size shorthand, and preserves curated galleries. Verify those prompt changes on fresh examples before a large batch.

## Deployment

This is an extension of the existing Cloudflare Worker, not a new hosting stack. Review the feature branch into `codex/listing-studio` after the pilot. The `wrangler.jsonc` configuration now names the existing account and production D1 database verified in the Cloudflare dashboard on December 4, 2026. It preserves the existing Drive root, `studio.atlantajake.com` custom domain and workers.dev endpoint. `keep_vars` retains dashboard variables; existing runtime secrets remain managed in Cloudflare.

The three tables in `0002_ebay.sql` were created through the production D1 console on December 4, 2026, and their definitions were read back and verified. No inventory rows were modified. The console operation did not add a Wrangler migration-history entry; the idempotent migration can safely run through Wrangler later to record it.

Cloudflare Builds was connected with owner approval on December 4, 2026, restricted to repository `jmlenterprisesllc/atlantajake.shop`. The pilot production branch is `codex/ebay-listing-studio`, root directory `listing-studio`, build command `npm ci && npm test`, and deploy command `npx wrangler deploy`. Build variable `NODE_VERSION=24` supplies the SQLite test runtime. Preview builds are disabled. Pushing this branch starts tests and deploys only after they pass; the first build passed all 122 tests and deployed version `02cf418a-9ffd-44fd-a531-96a284280c53`. The live workspace is https://studio.atlantajake.com/ebay.

From an authenticated deployment checkout with the production configuration:

```sh
cd listing-studio
npm ci
npx wrangler d1 migrations apply atlantajake-listings --remote
npm run deploy
```

Apply `migrations/0002_ebay.sql` before enabling the page. It only creates eBay tables. It does not rewrite or migrate Depop records. Existing secrets are reused; `OPENAI_EBAY_MODEL` is an optional override, not a required new credential.

Rollback: deploy the previous Worker/assets version. Retain the additive tables and eBay records for recovery; no destructive database rollback is necessary.

## Verification performed

- Node tests use synthetic fixtures, real SQLite with both migrations, actual Worker handlers and full JSDOM UI execution. Coverage includes authentication/CSRF, condition mapping, free shipping, source-price separation, stale revisions, sold filtering, escaped HTML, CSV column alignment/round trip, missing-field export, photo order, Drive-import isolation, generation caching/locking, failed generation/save retention, expired-session recovery and export-history failure.
- Existing Depop tests run with the eBay tests.
- Wrangler dry-run bundles the Worker and static assets successfully.
- The live page loaded 1,081 saved inventory rows. Its branded horse logo, cream layout, mobile-width preview and free-shipping tile were checked in a real browser.
- AJ1060 was loaded from Drive into an eBay-only draft. All four refreshed image URLs returned status 200 and JPEG bytes without authentication. Older saved workers.dev image links may need the same Drive refresh.
- One real AJ1060 generation exposed internal source commentary and an unsupported department/category assumption. Standard v2 strengthened direct seller voice and evidence-backed category selection; source-commentary and older-standard warnings remain advisory so CSV downloads are still allowed. The real replacement generation removed source commentary and corrected the A-grade condition wording. It still emitted a category while flagging the department as uncertain, so v3 suppresses that contradictory model suggestion while preserving a saved owner choice. All 124 local tests pass, including this regression and owner-override behavior. The live export check remains pending at this checkpoint.
- The production database and initial app deployment are verified. Seller Hub import, marketplace photo ingestion and policy settings remain unverified. The supplied draft CSV cannot set shipping policies or item specifics.

## Pilot acceptance

Before scaling, select one unsold SKU not already listed on eBay. Review its source/photos and generated copy. Check the public photo URLs without a Studio session: status 200, image content type and actual image bytes rather than a login/viewer page. Upload only its draft CSV, inspect the eBay upload report, and confirm the title, condition, price, rendered desktop/mobile HTML, gallery cover/order, item specifics and free-shipping policy. Then repeat with a crewneck, jeans and a hat. Record actual cleanup and generation usage before choosing a model or batch size for the full catalogue.

## References checked December 4, 2026

- [eBay US condition IDs and category differences](https://developer.ebay.com/api-docs/sell/static/metadata/condition-id-values.html)
- [Seller Hub draft and image fields](https://pages.ebay.com/sh/reports/help/create-listings-bulk/)
- [Inventory onboarding guide, page 15: pipe-separated image URLs](https://ir.ebaystatic.com/cr/v/c1/rsc/feeds/v1/guide-inventory-onboarding.pdf)
- [eBay clothing category reference](https://pages.ebay.com/sellerinformation/growing/categorychanges/clothing.html)

The seller-provided draft CSV and blank template are the export contract. Historical documentation and a valid URL shape do not prove today's marketplace import behavior; the one-row Seller Hub test remains required.
