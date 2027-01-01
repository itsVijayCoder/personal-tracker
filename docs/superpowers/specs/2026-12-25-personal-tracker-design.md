# Personal tracker: design

Status: approved by the owner on 25 December 2026. How it is built: [docs/plan](../../plan/README.md).

"The owner" is the one person who uses the app. This repository is public, so it holds no real names, figures, banks or habits: every amount and name here is made up.

Visual sources, all self-contained pages that open in a browser:

- [Prototype](../../design/prototype.html): layout, gestures and wording. If this document and the prototype disagree, this document wins.
- [Design system](../../design/design-system.html): tokens, type, components, motion and wording rules.
- [Money and Settings](../../design/money.html): the four tabs, the three ways of adding that were compared, accounts, types and categories, what counts as spending, and every setting.
- [How it works](../../design/how-it-works.html): how Add works, the navigation, the free-plan limits and the step-by-step plan.
- [Workflows and architecture](../../design/architecture.html): the same plan as diagrams.
- [Lock screens](../../design/lock-screens.html): three options. The owner chose A, Quiet sky.

Where the prototype is simpler than this document: a transfer cannot repeat or be dated ahead; cards and loans do not ask which account pays them, and a new card does not ask how much is on the bill already issued; "Move to a loan" is not a button; matching an entry to a bill, bringing in a CSV file, and closing an account that a bill still uses are not built; removing a smaller category does not say how many entries it had.

Items marked **(my call)** were proposed, not asked for. They are open to change.

## 1. Intent

A private app for one person, covering money, health and ideas, plus documents that expire. Money and subscriptions come first.

Most trackers record the past and get abandoned. This one looks ahead and answers three questions on opening: am I okay, what is coming, and what needs a decision from me?

**Goals**

- Know what is safe to spend before the next payday, at a glance.
- Track every rupee day to day: what was spent, on what, and from which card or account, against salary and other income.
- See every bill, renewal, health date, idea and expiry on one 30-day timeline.
- Add anything in a few taps, on a screen that shows every choice, without the app ever guessing silently.
- Fit any person's money: as many cards, accounts, categories and types as needed, named and ordered by the user.
- Be asked for a decision only when it matters, with two choices and undo.
- Feel native on a phone, premium, and simple to navigate.
- Cost nothing. No part of this project may ever be paid for.

**Success (my call):** a full month of real money runs through it; a normal entry takes under 10 seconds; the Sunday review takes about two minutes.

**Not in this version:** bank logins, reading bank statements or SMS, Apple Health or Android health import, home screen widgets, a native app, multiple users or sharing, streaks and badges, AI of any kind, multiple currencies, prices of investments, shared wallets, insurance claims, photos of receipts or documents.

**This fails if** it shows a confident number that is wrong, nags, needs filing or categorising work to be useful, leaks money or health details, or ever sends a bill.

## 2. Decisions and approaches

Chosen by the owner on 25 December 2026:

- The Horizon design with Stack's swipeable decision cards, as a web app first.
- Next.js, deployed on Cloudflare with Cloudflare's database, in place of Convex.
- shadcn components, with everything built from reusable components.
- A clean architecture that follows SOLID, DRY and common industry practice.
- A sign-in, with unlock by fingerprint and by MPIN.
- Credit cards are used daily and cleared in full each month, so the money rules start from that.
- Lock screen A, Quiet sky.
- **Zero cost, as a hard rule.** Free plans and free tools only, everywhere.
- TanStack Query, Zustand and Zod are welcome in the stack.
- Layout 1: four places with Add in the middle.
- A Money section for daily tracking, with categories, card and cash, salary and income, and the features people expect of a money app, kept simple.
- More ways to customise the app in Settings.
- The look may be refined, but nothing in it may get worse.
- Money layout A: four tabs, Spending, Income, Accounts and Plan.
- Every list is the owner's to change: several credit cards and accounts, categories, types, and so on.
- One text box is not the way to add things. It is annoying and hides how the inputs work. Adding must be as smooth as a good finance app.
- Other apps are a reference for useful features only. The interface copies none of them.
- Adding money is one screen: amount, categories, details and keypad together.
- A domain on Cloudflare exists. It is discussed when the address has to be fixed, at the end of step 1.

| Question | Options considered | Picked |
|---|---|---|
| Design | Horizon: tab bar and a balance line you drag. Stack: four large cards. Dial: a 30-day ring. | Horizon, with Stack's decision cards on its home screen |
| Phone | Installable web app: one codebase, but no health data or widgets. Expo native app: both of those, but a second interface to build. | Web app first |
| Running Next.js on Cloudflare **(my call)** | A: Next.js builds the app into fixed files, and a small API answers for the data. B: Next.js renders each page on the server, through vinext or OpenNext. | A. Cloudflare serves fixed files free and without limit. B spends processor time on every page, and the free plan allows 10 ms a request, which Cloudflare says sign-in and page rendering often exceed. |
| Database **(my call)** | D1: SQL, relations, 7-day restore on the free plan. Durable Objects with SQLite: live updates between devices, more plumbing. KV: no relations or transactions. | D1 |
| Navigation | Four places with Add in the middle and a More button. Five places with plain names. No tab bar, four large doors on home. | Four places with Add in the middle, chosen by the owner |
| Money layout | A: four tabs under the sky. B: one page led by a calendar. C: one page led by the accounts. | A, chosen by the owner. Each tab answers one question, and Money looks back the way Home looks ahead. |
| Adding money | A: one screen with amount, categories, details and keypad together. B: step by step, amount then category. C: category buttons on the Money page, then a keypad. All three are drawn in *Money and Settings*. | A, chosen by the owner. It takes the same number of taps as B, shows everything before saving, and is the same screen for expense, income, transfer and editing. |
| Kinds of entry **(my call)** | One kind for each situation, fourteen in all, as an earlier draft had. Or four kinds, with the accounts on each side deciding the rest. | Four: expense, income, refund, transfer. Any new account then works without new rules. |
| Your own account types **(my call)** | Fixed types. Free types with no meaning. Free types that each follow one of four behaviours. | The third. You name it, the behaviour keeps the sums right. |
| Smaller categories **(my call)** | None. One level inside a category. Any depth. | One level. It covers Food, Lunch and stays one tap. |
| People who owe you **(my call)** | A separate system for debts between people. Or each person treated as an account. | An account, inside the code only. Lending, borrowing and being paid back become transfers. |
| Sign-in **(my call)** | Passkey only. Email and password with a second factor. Google sign-in. Cloudflare Access in front of the app. | Passkey only, with recovery codes. Nothing to phish or forget, and no outside account. |
| Decision cards **(my call)** | A separate full-screen deck, or a stack directly on the home screen. | On the home screen. One less place to go. |

Trade-offs to accept:

- **No server-rendered data.** Pages arrive without figures, which fill in after unlock. Server Actions, Next.js route handlers and middleware are not available. The app does not need them, and in return a page can never leak data, because no page contains any.
- **The app can pause, but never charge.** Past a daily free limit it returns errors until midnight UTC, which is 5:30 am in India. Expected use is about 1% of the limits (section 6).
- **No live sync.** Convex pushed changes between open devices. With D1, a device refreshes when you return to it and after each change. One person on two devices will rarely notice.
- **Cloudflare can read the data.** It is encrypted on their disks but not end to end.

## 3. Places

| Place | Route | Contains |
|---|---|---|
| Home | `/` | Safe to spend and the horizon, one decision stack, At a glance, Coming up |
| Money: Spending | `/money` | Spending by day, today, by category, by account, against last month |
| Money: Income | `/money/income` | Received, six months in and out, what is expected, where it goes |
| Money: Accounts | `/money/accounts` | Every account and card, savings and loans, what you have and owe over time |
| One account | `/money/account?id=` | Its amount, six months, its bill if it is a card, its entries |
| Money: Plan | `/money/plan` | Safe to spend as one bar, coming up, subscriptions, budgets, goals, lent and borrowed, loans |
| One person | `/money/person?id=` | What is open between you, what is planned to pay it back, its entries |
| All entries | `/money/entries` | Every entry, with search and filters |
| One category | `/money/category?id=` | Its month, six months, budget, smaller categories and entries |
| Health | `/health` | Weight trend, BMI, waist, sleep |
| Ideas | `/ideas` | In progress, Next, Parked |
| Documents | `/documents` | Expiry dates, soonest first |
| Settings | `/settings`, one fixed page per group, and one per list: accounts, account types, categories, your own measures | Eight groups, listed in 4.11 |
| Sign in | `/sign-in` | Passkey sign-in, recovery code |
| Set up | `/set-up` | The first run, from the step that is missing |

The lock is not a place. It covers whichever page you were on, and you return there.

- **Phone:** a bottom bar with Home, Money, **Add** in the centre, Health and Ideas. A More button at the top right of every page opens Documents, Sunday review, Settings and Lock now. Documents has a Back button.
- **Desktop,** from 900 px: side navigation listing every place, with Add at the top. Two-column content.
- **Home, in order:** safe to spend and the horizon; one decision stack; At a glance, four tiles that open the four areas, each with a small chart; Coming up, three rows and "Show all"; Added today. Settings can reorder or hide everything below the stack.
- **Money** opens on Spending. Three buttons, Expense, Income and Transfer, sit under the chart on Spending and Income. The four tabs sit in the sky at the top, always in the same place, and Back always returns to the tab you came from.
- **Every area page:** its main figure, then one main button (Log weight, New idea, Add document), then grouped boxes. Long lists show three rows and "Show all".
- **Cost of this layout:** Documents is two taps away instead of one, because it is opened a few times a year.

### Rules that keep it easy

Each comes from a known UX law. That these make the app easier for the owner is an assumption to test in step 3, not a result.

| Rule | Law |
|---|---|
| Plain names, Add in the centre, menu at the top right, and a keypad with category buttons, as in most money apps | Jakob |
| Add opens on the right form for the page you are on. Two choices on a decision card, never more. | Hick |
| Frequent actions sit within reach of a thumb. Every target is at least 44 px. | Fitts |
| Lists show three rows, then "Show all" | Miller |
| Related things share a box, and each area keeps one colour everywhere | Proximity, Common region, Similarity |
| One highlighted thing on a screen: the decision, or the main button | Von Restorff |
| Your usual card and today are already filled in. The Save button names what is still missing. | Tesler, Paradox of the active user |
| The app does the sums, and "How?" shows them | Tesler |
| The Sunday review says "Step 2 of 4", keeps your place, and ends clearly | Goal gradient, Zeigarnik, Peak-end |
| Nothing is saved on a guess, and every save can be undone | Loss aversion |
| The figure and line move at once, before the server answers | Doherty |

## 4. Behaviour

### 4.1 Horizon

- Shows the projected balance at the end of each day, from today to day 30, as a stepped line. Dots mark health, ideas and document dates.
- At rest, the figure is **safe to spend**. Moved to another day, it is that day's projected balance, and the list below shows only that day. "Back to today" returns.
- "Drag to look ahead" shows under the line until the first drag.
- "Safe to spend: How?" opens the sum: each account that counts, plus any income that arrives before the lowest day, less bills up to that day, less what you owe on cards, less the cushion. The lines always add up to the figure. When money is short, the last line says how much is missing.
- Drag tracks the finger exactly, then snaps to the nearest day. Arrow keys move one day.
- Sky warmth on a chosen day = `1 - clamp((balance / cushion - 1.75) / 1.5, 0, 1)`.
- Sky warmth at rest = `1 - clamp(safe / (cushion / 2), 0, 1)`: fully clear when safe to spend is at least half the cushion, fully warm at ₹0. The sky and the figure can never disagree.
- Between clear and warm the colours blend in OKLCH, so the sky passes through dusk pink rather than grey.
- With a zero cushion, use a tenth of monthly bills in its place; if that is also zero, stay clear, but fully warm once the amount shown is below zero.
- The scale fits the largest and smallest projected values. Negative balances draw below a visible zero line.

### 4.2 Decision stack

- Up to three cards are visible. Right takes the white button's choice, left the dark button's. A swipe counts past 120 px including momentum.
- During the drag, the choice's name fades in on the card and the next card rises.
- When a choice needs more input ("Log weight"), the card springs back and a sheet opens. The card goes once that is saved.
- Each choice shows a toast with Undo for 4 seconds. Undo brings the card back from the side it left.
- Order: due date, then money, health, documents, ideas.

| Card | Appears when | White choice | Dark choice |
|---|---|---|---|
| One account short, enough elsewhere | One account would go below zero before payday, but the others cover it | Move money: opens a transfer with both sides and the amount filled in | Got it: quiet unless the gap grows or payday comes |
| Possible match | An entry made offline looks like an open bill | Same thing: settles the bill | Separate: keeps both |
| Bill still waiting | A bill reopened by a balance check is 3 days older. At once for a payment to a card of which the app cannot tell the bill | It has gone out: enter the day. Today is filled in, or the day it was planned for when nobody has said "Not yet" or checked its accounts since | Not yet: asks again in 3 days |
| Income not confirmed | Any income item is due and not settled | It arrived: enter the amount and the day, prefilled with what was expected | Not yet: asks again tomorrow. After 7 days it becomes "Skip this one". |
| Card bill ready, one for each card | The day after that card's statement day | It matches | Enter the amount: replaces the app's figure with the statement's |
| Short of cushion | Lowest − set aside for cards, both from section 5, is under the cushion, and no account is asked about above | See the bills: opens that day, or the list of bills when it is today or beyond the horizon | Got it: quiet unless the shortfall grows by ₹500 or a tenth of the cushion, whichever is more |
| Trial ending | From 3 days before the last day of a trial to that day | Keep it: quiet for 90 days | Cancel it: nothing is charged then, also not on that day |
| Little-used subscription | Charge due within 7 days, use known for at least 3 of the last 4 finished weeks, and fewer than 4 uses lately (4.4) | Keep it: quiet for 90 days | Cancel it |
| Reminder due | A reminder's date has arrived | Done | Tomorrow |
| Loan cleared | A loan of yours owes nothing and still has a payment | Move its payment to the next loan | Stop the payment. With no other loan to pay, Stop is the white choice and the dark one is Got it: quiet for 90 days |
| Weigh-in | 7 days since the last weight, only if one has been logged | Log weight | Skip this week |
| Idea returns | Its return date has arrived | Start it | Park it again: 30 days |
| Document ending | 30, 12 and 3 days before, and daily once expired | Mark renewed: asks for the new date, default one year on | Remind me later: next threshold |

"Cancel it" ends the subscription in this app only. If a cancel link is saved, the toast offers "Open cancel page". Text always says the provider must be cancelled too.

- One shortfall is one question. While an account is short, that card says how far under the cushion you are as well, and its "Got it" counts for both. Two short accounts are two questions.
- "Got it" remembers the amount it was said at, and the payday that ends it. A new payday is a new question.
- "Move money" asks for what the other account can give without going short itself, and the card asks again for the rest. The card goes once the transfer is stored, not when the form opens.
- A loan that owes again takes its card back. A payment that was stopped starts again when the loan is changed and owes something, and the form says so. It goes on by itself, like that of a closed loan, when the loan owes more after a correction: what paid it off has not gone out after all or was less, or a balance check finds more owed. Before such a change is saved the entry form says that the loan is paid again, and that safe to spend depends on its next payment. What the loan gives anew does not start it.

### 4.3 Adding things

**The rule: every choice is a visible button, and nothing is saved until you press Save.** The app fills in what it can and never guesses silently.

**Where it starts.** The + in the bottom bar opens the form that fits the page you are on: expense on Home and Money, income on the Income tab, weight on Health, idea on Ideas, document on Documents. A row of named buttons at the top (Money, Health, Idea, Document, Reminder) switches. Settings can make + always open on Money. On the Money page, Expense, Income and Transfer each open the same money screen, already set.

**The money screen.** One screen for adding and for editing:

| Part | What it does |
|---|---|
| Expense, Income, Transfer | Changes the kind. The amount, note and date stay. |
| Amount | The app's own keypad adds, takes away and divides: `450 + 120`. A computer keyboard can multiply too. × and ÷ come first, as on any calculator. |
| Effect | Beside the amount: "Safe to spend: ₹6,863.", "Not new spending.", "Ravi will owe you ₹1,370." |
| Note | Optional. A known word picks the category while you type, unless you have picked one. |
| Categories | A button for each, in your order or most used first, and New at the end. After one is picked, its smaller categories appear in a row. Before that, the row offers "Add again": what you buy most, one tap to fill in. |
| Paid with, or Into | Your usual account, already chosen. Tap to see all of them with their amounts, or create one. |
| When | Today, the last six days, or any date |
| Repeat, payback | Weekly, monthly or yearly, every one or every few. A subscription can start with a free trial and keep the link where it is cancelled. "Someone will pay me back" and who. A refund, and an entry that is stored already, cannot repeat. |
| Save and next, Save | Save shows the amount: "Save ₹570". Until it can save, it names what is missing: "Enter an amount", "Pick a category". |

- **Transfer** shows From and To in place of categories, with a button to swap them, and shortcuts: Pay each card with a balance, Take out cash, Save, Lend. To can be an account or a person. The app names the result: "Everyday card bill paid", "Cash withdrawn", "Lent to Ravi". This is the only place that needs to know about moving money, and it covers the card bill, cash, savings, loans, lending and borrowing.
- **Refund** is a button among the income categories. It asks which category the money was first spent on, lowers that, and goes back to your usual card unless you change it. It is not income.
- **Creating something halfway** (a category, smaller category, account, type or person) returns to the entry with the new thing chosen and nothing lost.
- **Someone will pay me back** records the whole amount as owed by that person, with its category kept on the entry. It is not your spending. To split a bill, save your share as one entry and theirs as another **(my call)**.
- **A date ahead** makes a planned bill, expected income or planned transfer on the horizon, and no balance changes until then. Only money from one loan to another cannot be planned and cannot repeat: it is recorded on the day it moves.
- **Repeat** saves today's entry and starts a subscription, if the category is Subscriptions, or otherwise a bill, regular income or regular transfer from the next date.
- **Save and next** keeps the kind, account and date, and clears the rest.
- **On a computer** the number keys, + − * /, Backspace and Enter work without clicking.
- **Editing** opens the same screen filled in, with Delete in place of Save and next. The effect shown is that of the change, not of adding the entry again.

**Health** offers Weight, Waist, Sleep and your own measures. **Idea**, **Document** and **Reminder** are one short form each. Goals are added from Plan.

**Each type answers a fixed question.** That is how the app knows what you want from an entry:

| Type | What you get back |
|---|---|
| Expense | New safe to spend, and what is left today |
| Income | New safe to spend |
| Transfer | What it means, and the effect on safe to spend |
| Subscription | Monthly total, the renewal on the horizon, and later "Are you still using it?" |
| Bill | A drop on the horizon on its day |
| Weight | BMI and trend, and a weekly prompt |
| Waist | Compared with half your height |
| Sleep, your own measures | Your week's average |
| Idea | It returns as a card in 14 days |
| Document | Cards 30, 12 and 3 days before it ends |
| Reminder | A card on the day |

**Details**

- A new subscription's next charge defaults to one month from today, and a bill's to a week, both visible and editable.
- **Matching.** If an expense or income shares a word or a category with a bill, subscription or income due within 7 days either side, the screen offers "This is your rent". It is switched on only when the amounts are within 20% of each other. Otherwise it is offered switched off, showing both amounts, so a ₹300 bike rent can never settle a ₹22,000 house rent. A transfer to a card or loan matches its open bill or payment the same way. The main income matches its nearest open date up to half a period away, and an overdue item can always be matched, however late. This covers items still open and those the app has already assumed paid. Saving settles an open one, or replaces the assumed payment with the real one, so nothing is counted twice.
- Which words pick which category comes from a keyword list. Saving a noted entry under a different category teaches that word for next time. Settings lists what it has learned and can remove any of it.
- Limits: amounts from ₹1 to ₹1,00,00,000 with up to two decimals; weight 20 to 400 kg; waist 30 to 250 cm; sleep up to 24 hours. Outside these, the screen explains and Save is off.

#### Typing one line, an optional extra

Off by default, and built last (step 7), only if the owner still wants it then **(my call)**. Settings, Adding, "Type it in one line" adds a tab to Add. It is for speed once the app is familiar, and nothing else depends on it.

Recognition is a fixed list of written rules that run on the device. There is no AI, nothing is sent anywhere to be understood, and the same line always gives the same result. The tab shows what it recognised, the reason, other types as buttons, and the effect. Save is a separate press. Every result is one of the entries above, so a typed line and a tapped entry can never behave differently.

**First the line is split into parts:** amounts (`22k` and `1.5 lakh` count), a currency sign, a leading `+`, a date, how often it repeats, `cash`, `card`, `bank`, `upi` or the name of an account, and the words left over. `card` means your usual card, or your first one if you usually pay another way; `bank` and `upi` mean the account your income goes to. A number attached to a unit, such as `5 km`, `500 g` or `bp 120`, is not an amount. **Then the first matching rule wins:**

| Order | You type | Becomes |
|---|---|---|
| 1 | `idea: text` | Idea, parked for 14 days |
| 2 | `78.4 kg`, `weight 78`; `waist 88`; `slept 6h 40m`, `7 hours sleep`, `7h`. The whole line must be about it, so `25 kg rice 1200` is not a weight. | Weight, waist, or sleep for last night |
| 3 | `8000 steps`, `bp 120`, `weight 172 lbs`: only numbers with units, and no currency sign | **Asks.** Never money by default. Steps are not tracked, and it says so. It keeps weight in kg and size in cm. |
| 4 | `passport expires 12 Aug 2027` | Document |
| 5 | `2 coffees 240`: two possible amounts | **Asks** which is the amount. `2 coffees ₹240` does not need to. |
| 6 | `rent 22000 monthly`, `News 299 monthly`, `salary 80000 monthly`, `sip 5000 monthly` | Repeats. A `+` or an income word makes it money in. Loan and EMI make it a loan payment. Savings words (row 10) make it a repeating move to savings. Words such as rent, electricity, internet and insurance make it a bill. Anything else is a subscription. |
| 7 | Words you have corrected before | The type you chose. A date ahead still makes it a planned item. |
| 8 | `ravi paid back 500`, `got 500 back from ravi`, `paid back meena 1000` | Repayment. Lowers what is open with that person. Not income or spending. |
| 9 | `refund 500`, `+500 refund`, `cashback 50` | Refund to your usual card, lowering what you owe and this month's spending in its category. Another account can be chosen. |
| 10 | `500 to savings`, `saved 2000`, `sip 5000`, `mutual fund`, `ppf`, `fd`; `withdrew 5000 from savings`, `fd matured 50000` | Moves money to savings, or back when it says "from", "matured", "redeemed" or "closed". Not spending or income. |
| 11 | `3000 card payment`, `paid my card 4000` | Transfer to the card. With more than one card owing, it **asks** which. Not new spending. |
| 12 | `atm 2000`, `withdrew 2k`, `took out 3000 cash` | Transfer from the bank to cash. Not spending. |
| 13 | `cash 1640 left`, `bank balance 39000` | Corrects that account's figure. Not spending. |
| 14 | `gave 500 to ravi`, `sent 2000 to mom` | **Asks** whether it will be paid back. Yes makes it lent, no makes it spending. |
| 15 | `lent 500 ravi`, `borrowed 1000 from meena` | Lent or borrowed |
| 16 | `250`, `₹250`, `250 upi`: an amount and no other words | **Asks** "250 of what?" With a `+` it is money in. `2000 cash` offers "I took out" first. |
| 17 | `12000 insurance 3 Jan`, `salary 80000 1 Jan`: a date ahead | A planned one-off bill, or expected money in. It appears on the horizon and does not touch today's balance. A date ahead on any row from 8 to 15 makes that same move, planned. |
| 18 | `+5000 freelance` | Money in, into the bank |
| 19 | `salary 80000`, `bonus 5000` | Money in, into the bank |
| 20 | `netflix 649`, `gym 1500`: a known service | **Asks** whether it is one-time or repeats |
| 21 | `240 lunch`, `lunch 240 cash`, `petrol 500 upi` | Expense, paid that way. `lunch card` means paid by card, but `metro card` and `gift card` are things you bought. |
| 22 | `blood test 9 Jan`, `call mom tomorrow`: words and a date | Reminder. Medical words file it under Health, otherwise Ideas. |
| 23 | Words with no number or date | Idea, parked for 14 days |

**Dates.** `today`, `tomorrow`, `yesterday`, weekday names, `3 Jan` and `3 Jan 2027` are understood, and the preview always shows the full date.

- Without a year, documents, reminders and repeating items use the next such day.
- With a one-off amount, the nearest day is used. If that is more than 30 days back, or the day is a weekday name, it asks: last or next?
- No transaction is ever dated after today. A date ahead always makes a planned item, and a remembered correction cannot change that.

**When it asks,** there is no Save button until you choose, and Enter does nothing. The choices for a bare number are narrowed by what is already known:

- "I spent", "every month" and "I received" are always offered.
- "My weight" is offered first if the number is within 15 kg of the last weight. So `78` offers it and `250` does not.
- "Hours of sleep" is offered from 3 to 14.
- A currency sign, `rs`, `/-` or a leading `+` limits it to money.

**It remembers your corrections.** If you change a type it recognised, or answer "one-time or repeats?", the words are saved without the number and date, and get that type next time, with the reason "You chose this last time". Answers about a bare number, a date or which number is the amount are not remembered. Settings lists what it has learned and can remove any of it. The list is stored in `settings` and works on every device.

**The honest limit of rules:** they know only what is written down. An unusual phrase will ask, or land as the wrong type in the preview, one tap from the right one. Each phrase that goes wrong in real use becomes a new rule and a new test. The prototype's rules pass a list of 124 test lines, which the app inherits.

### 4.4 Subscriptions

- A row shows price, use and next charge. Its sheet offers "Used it today", Keep, Cancel, edit, and "Don't track use" for things that are always on.
- Use is a count per week, Monday to Sunday. "Used it today" adds one; the Sunday review asks for a rough number. A week with no answer is unknown, not zero.
- **Uses lately** = the known ones among the last four finished weeks, scaled up to four weeks and rounded, plus this week so far. Until three of those four are known, show the price and make no judgement. The screen says "in the last 4 weeks", because weekly counts cannot say more than that.
- Cost per use = monthly price / uses lately, shown as "about".
- Bills are never judged by use.
- Yearly prices count as one twelfth in the monthly total, but appear on the horizon in full on their real date.

### 4.5 Loans

- A loan is an account whose type behaves as "Owed, paid over time". It has a balance, a yearly rate, a monthly payment, its day, and the account it is paid from. The payment is a monthly transfer on the horizon.
- A credit card balance you are not clearing belongs here. "Move to a loan" on the card's page records a transfer **from the loan to the card**: the card owes less and the loan owes more. Safe to spend then counts only the monthly payment. It goes to a loan that is there, or to a new one that is made with it, and one Undo takes back both.
- The slider in Plan shows the effect of paying extra. Extra goes to the highest rate first, and the slider assumes that from the month after a loan is cleared, its payment goes to the next. What is left over of a payment stays with you and is in no sum, so the date is the same all through a month. The payment of a loan that is cleared, and of which nobody has said yet where it goes, counts for the next one from the coming month on. It counts from the next payment of that first loan on, as the saved plan does. What else is planned to a loan or out of it counts on its day, as on the horizon.
- "Make this my plan" adds the extra to the highest-rate loan's monthly payment, on its normal date, from its next payment on. Of loans with the same rate it goes to the one with less left. It is kept there only, so the slider starts at nothing again. Before it is stored, the sheet says which account pays and what safe to spend is then. When that loan clears, a card asks before moving the payment, but not while money planned out of that loan is still open. Nothing moves by itself.
- If a payment does not cover the interest, say "At this payment the loan never clears" and give the smallest payment that would, however long it takes. Where something extra comes in steps that do not fit into ten years, such as every seven, it can be a little more than that. Where two such things overlap, such as every six and every eight years, it can be a few paise too little. A loan that nothing pays is named, and the slider then says when the others are gone. Without a rate, the interest is counted as nothing, and that is said wherever a date or an interest stands.
- The page of a loan says what is paid next, when it is gone and the interest until then. A later month that is paid ahead or skipped is not counted as still to come, and something extra begins after it. A next payment within a year is always named, and a later one may be left out. While amounts are hidden, no month is shown, as it would say how much is owed.

### 4.6 Health

- BMI = kg / m². Standard ranges: under 18.5, 18.5 to 25, 25 to 30, over 30. A setting switches to the 23 and 27.5 cut-offs used for Asian populations.
- State the range neutrally, and say BMI is a screening number that cannot tell muscle from fat. Never give medical advice.
- Waist shows beside half the height as a common guide.
- **Your own measures.** Add anything counted with a number, such as glasses of water, with a name and a unit. It gets a line and a weekly average, and no judgement. Removing one asks first, because its numbers go with it.

### 4.7 Sunday review

1. **Money.** Spending against last week and biggest category. Check the balance of each bank account and what each card says you owe (section 5). Give a rough count for each tracked subscription.
2. **Weight.** Stepper from the last value, or skip.
3. **Ideas.** Pick one for the week. It moves to In progress and the others in progress move to Next.
4. **Next seven days.** Read, then finish.

It shows "Step 1 of 4", has a Back button, and ends with one line on what changed. On the first review of a month it also offers "Save a copy of your data", because the free database keeps only 7 days of history **(my call)**.

Each step saves on its own. Leaving and returning the same day resumes at the first unfinished step. The review can be opened any day.

### 4.8 First run

1. Enter the set-up code, then create a passkey with your fingerprint or face.
2. Choose an MPIN, typed twice.
3. Save eight recovery codes. "I have saved these" must be ticked.
4. Your accounts. One bank account with its balance is the only required money answer. Then, if you have them, cash in hand, other accounts, and each credit card: the day its bill closes, the day it is paid, which account pays it, what you owe now, and how much of that is on the bill already issued (₹0 if paid). Everything can be added later.
5. Cushion (default ₹10,000), payday and salary.
6. The card or account you pay with most.
7. Regular bills, then subscriptions, as two short lists.
8. Height and weight, optional.

Progress saves after each step. With no payday set, safe to spend covers the next 30 days and says so. Every empty list says what to add.

### 4.9 Sign-in and unlock

Two separate things. **Signing in** proves who you are on a new device and is rare. **Unlocking** reopens the app on a device already signed in and is daily.

| | Sign in | Unlock |
|---|---|---|
| When | A new device, after signing out, or after 90 days unused | After one minute away |
| How | Passkey: fingerprint, face or the device's own screen lock | Fingerprint or face, or the MPIN |
| Without it | A recovery code, which only lets you create a new passkey | Fingerprint if the MPIN is forgotten, and the reverse |

- **Fingerprint.** The app asks as soon as it opens where the browser allows it, and always offers a button. Browsers differ on whether a tap is needed first. Labels follow the device: "Unlock with Face ID" on iPhone.
- **A limit no website can change:** if a fingerprint fails, the phone offers its own passcode instead. Anyone who knows the phone's passcode can open the app.
- **MPIN.** Six digits **(my call)**. Repeats and runs such as 111111 and 123456 are refused. One MPIN for the account, usable only on devices already signed in with a passkey. It never signs in a new device.
- **Wrong MPIN.** The screen says how many tries are left. After five wrong in a row the MPIN stops working on that device until a fingerprint unlock. Closing the app does not reset the count.
- **Lock timing.** Locks after one minute away by default. Settings offers at once, 1, 2 or 5 minutes. With the app open in front of you, it locks after five minutes without a touch, whichever you choose.
- **Locked means locked.** The server returns no data until unlock. The lock screen shows no amounts, no count of decisions, and always a clear sky, because a warm sky would give away a tight week. The one exception is the number of entries typed on this phone and not yet sent.
- **Leaving the app** covers the screen so the app switcher shows no figures. iPhone may take its picture first, so this is best effort.
- **Sensitive actions** ask for a fresh passkey check, even when unlocked: export, delete everything, change MPIN, add or remove a passkey, new recovery codes. The MPIN is not enough for these.
- **New device.** Passkeys sync within Apple, Google or a password manager. Across those, choose "use a phone" and scan the code. A second passkey is suggested, not required.

### 4.10 Money, day to day

**Spending**

- The header shows spending this month, what is left of the budget, and how much of that is for bills still to come. A month that is over, and the one in which somebody began, show their days instead: nobody knows what the budget was, or all that was spent. Arrows move between months.
- A month that was not seen from its first day can miss salaries, expenses and refunds. So the figure above it, here, on Income and of a category, and every budget held against it, says that it is by what was added here, and neither "at most", "at least" nor "since" a day. The bars of six months draw what was added.
- **The skyline:** one bar for each day's everyday spending, leaving out bills and subscriptions so that rent does not flatten the rest. A dashed line marks a usual day. Drag, tap or use the arrow keys to pick a day; the figure and the list below then show only that day. "Whole month" returns.
- **Today:** what you spent today against today's share, and today's entries.
- **Where it went:** categories, largest first. Every bar is the same blue, so no colour has to be learned; the icon and name carry the meaning. Amber means over 90% of a budget, red means over it. A category that is mostly one bill, such as rent, is not marked amber.
- **How you paid:** one part for each account you spent from, largest first, in that account's colour with its name. Refunds, and money a friend will not return, are separate lines below it. Together they always add up to the month's total.
- **Against last month:** compared with the same day of last month, never with a full month. Hidden until last month was tracked from its first day.

**Income**

- Received this month, and what is not spent yet. Six pairs of bars show money in and out. Tap one to open that month.
- **Where it goes** splits the month's income into bills and subscriptions, everyday, loan payments, saved, lent, and not spent yet. Not spent yet = income − spending − paid to loans − saved − lent, each as defined in section 5. A part at or below zero is left out of the bar. If more went out than came in, the header says by how much.
- In the bars, "out" is spending plus loan payments.
- Expected income shows its date. It joins a balance only once you confirm it (section 5).

**Accounts**

- The accounts you spend from and your cards appear as a stack of cards, in your order and colours. The one in front shows its amount, actions and latest entries. The others show their amounts, and a tap brings one forward.
- Actions depend on the account: Pay bill for a card, Transfer for the rest, then Adjust (check the balance) and Edit.
- A credit card also shows its bill so far, when it closes, when it leaves which account, and how much of the limit is used. A bill that is overdue leaves the account that it was made for, also when the card is paid from another one since. Pay bill waits until the bill is known.
- Below: savings, investments and loans as a list, then **Over time**, six months of what you have, what you owe, or the difference, and the sum that makes it up. People who owe you, and whom you owe, are part of that sum. A card in credit is owed to you, and takes nothing off what another card owes.
- Each account has its own page with six months of its balance and all its entries.

**Accounts are yours to define**

- Add as many as you like. Each has a name, type, colour (eight), order and opening amount. Cards add a closing day, a due day, the account that pays them, how much of what you owe is on the bill already issued, and an optional limit. Loans add a rate, a payment, its day and the account that pays it. Days run from 1 to 28, so every month has them.
- **A type is a name, an icon and one of four behaviours.** Seven types to start with: Bank account, Credit card, Cash, Wallet, Savings, Investment, Loan. Add your own, such as Meal card or Fixed deposit.

| Behaviour | Meaning | Safe to spend |
|---|---|---|
| Money I can spend | Bank, cash, wallets, prepaid cards | Counts, unless switched off for that account |
| Money set aside | Savings, deposits, investments | Never counts |
| Owed, cleared every month | Credit cards | What you owe comes off straight away |
| Owed, paid over time | Loans, an old card balance | Only the monthly payment comes off, on its day |

- A type's behaviour is fixed once an account uses it. An account can change type within the same behaviour, or between "Money I can spend" and "Money set aside"; the app says that past charts will be worked out again. It can never change to or from a card or a loan, because every past payment would change its meaning. A card balance becomes a loan by a transfer (4.5).
- **Closing an account** needs it to be at zero, not used by an open bill, payment or income, not the account that pays a card or loan, and not your usual account or the one income goes to. If it is not, the app says what is in the way. A closed account leaves every picker and keeps its entries. Changing or deleting one of them so that it is no longer at zero opens it again, and the app says so. Nothing planned leaves from a closed account or goes to one: what would bring such a thing back, as a correction can, is refused, and the app says which account to show first. One that was never used is deleted instead.
- The first account cannot be closed until another one exists that you can spend from.

**Plan**

- Safe to spend, drawn as one bar: bills, cards, cushion and safe. The bills part is spendable less lowest (section 5), so it already allows for income that arrives first. When money is short, the cushion part shrinks before anything else, and the line below says how short it is. So the parts always add up to the money you have, except when bills and cards alone are more than that; then the bar is full and the line says so.
- Then coming up, subscriptions, budgets, saving goals, lent and borrowed, and loans.

**Entries**

- Tap any entry to change anything about it, even its kind, or to delete it. Both can be undone. An entry that settled a bill stays linked to it after an edit. Deleting one asks "It has not gone out yet", which reopens the bill and never assumes it again, or "Skip this one". Changing the kind of such an entry asks the same.
- Search looks at the note, category, account and amount. Filters: expense, income, transfer, and any account.

**Categories**

- Expense and income each have their own list. Ten for expense to start with: House, Food, Groceries, Bills, Subscriptions, Shopping, Travel, Fun, Health, Other. Seven for income: Salary, Freelance, Bonus, Interest, Gift, Sold, Other income.
- Add, rename, reorder, change the icon, and for expense set a budget. The list says what the budgets add up to, beside the one of the month.
- **Smaller categories** sit inside an expense category: Lunch and Coffee inside Food. One level only. They are optional on every entry. Totals and budgets belong to the main category, and its page shows how it splits.
- A category with entries is hidden, not deleted, so old entries keep theirs. One without entries or planned items is deleted. "Other" and "Other income" always stay. A smaller category that is removed leaves its entries in the main one, and the app says how many first.
- **Budgets start empty.** After one full month, Plan offers a budget for each category from what was really spent, rounded up to ₹500 **(my call)**, and one for the month: all of these together, with what was spent outside of them rounded up in the same way. Nothing is stored until somebody has seen them and says so. Nobody has to guess on day one. Budgets can be turned off.
- A hidden category keeps its budget and shows it again when it comes back. Until then it is in no list and no sum.

**Bringing in your history (my call, optional)**

- If the app you use now can save a CSV file, Settings, Your data, "Bring in entries from another app" reads it on the phone. You match its columns, then its accounts and categories to yours, creating any that are missing. A summary by month shows what will be added before anything is.
- Entries dated before an account's first balance check fill the charts and change no balance. Those from the same day or later are listed, and you choose whether to leave them out. Ones from the same day are saved as before the check unless you say otherwise.
- A file can have 20,000 rows. At most 5,000 are taken in a day, so that the free limits hold; a larger file says how many days it needs and goes on by itself when the app is opened.
- Bringing in the same file twice adds nothing new. Two identical rows in one file are still two entries. The whole import can be removed with one tap for as long as it exists.

### 4.11 Settings

The app must work well without ever opening Settings. Each row shows its current choice. Changes apply at once, with no Save button.

| Group | Options | Starts as |
|---|---|---|
| Look | Theme: auto, day, night. Sky: blue, sea, dawn, slate. Buttons: ink, blue, green, violet. Currency sign: ₹, Rs, $, € or none. Numbers: `1,00,000` or `100,000`. Movement: full, calm. Hide amounts. | Auto, blue, ink, ₹, Indian, full, off |
| Home and menu | Main figure: safe to spend, safe today, spent this month. Decision cards. Order of sections, and which show. Three places for the bottom bar. | Safe to spend, on, all, Money, Health and Ideas |
| Money | Accounts and cards. Account types. Categories. Budgets. Monthly budget. Cushion. A month starts on: payday, the 1st, or any day to the 28th. Card bills are paid from: money I have now, or my next salary. Payday and salary. | From first run, seven, seventeen, on, none, ₹10,000, payday, money I have now |
| Adding | What the + button opens. Usual card or account. Where income goes. Category order: mine, or most used first. Add again. Type it in one line. Which areas show. Words it has learned, each with Forget. | What fits the page, from first run, first bank account, mine, on, off, all, none |
| Reminders | Evening nudge: off, 8, 9 or 10 pm. Bills: 1, 3 or 7 days before. New decisions. Quiet from 10 pm to 8 am. | 9 pm once you allow notifications, 3, on, on |
| Health | Height. Your own measures. Weigh-in day, or do not ask. BMI ranges: standard or Asian. | From first run, none, the day of your first weight, standard |
| Privacy and lock | Lock after: no time, 1, 2 or 5 minutes. Fingerprint first. Cover the screen when switching apps. MPIN, devices, passkeys, recovery codes. | 1 minute, on, on |
| Your data | Bring in entries from another app (CSV). Save a spreadsheet (CSV). Save a full copy (JSON). Delete everything. | |
| Install app | One row, not a page: puts the app with the other apps of this device. | What this browser can do |

- **Sky colours change the clear sky only.** On a tight day every sky still turns warm, so the warning means the same in all four.
- **Four of each, not a colour wheel.** Every pair was measured for contrast, by day and by night. A free choice could make text unreadable.
- **Hide amounts** replaces every figure with dots. Charts keep their shape and lose their labels. It is also in the More menu, for when someone is next to you.
- Look and Hide amounts are also kept on the device, so the lock screen has the right colours and hidden figures never flash. Until it is known what was chosen on another device, a device that is opened shows dots. They reveal nothing about your money or health.
- The bottom bar always has Home and Add. A place that is not in the bar appears in the More menu, so nothing can be lost.
- Money always stays on the Add screen. Health, Idea, Document and Reminder can be hidden.
- **Lists share one design:** a row for each thing, New at the top, and Reorder, which shows up and down buttons that also work with a keyboard. Accounts, types, categories and measures all use it.
- The currency sign changes how amounts are written, nothing else. The app keeps one currency.
- **Install app says what is true for this device and this browser.** It has a button only where that does something: the browser's own question where the browser offered one, or a sheet with the steps on an iPhone, an iPad and in Safari on a Mac. Everywhere else it is a sentence. A page in a tab cannot know that the app is installed already, so it never claims it.
- On Apple devices the installed app keeps its own sign-in, apart from the browser, and the sheet says so.
- The evening nudge is sent only on days with no entries. Quiet hours never block the time you chose for it.

## 5. Money rules

- Amounts are whole paise. Display hides zero paise and uses Indian grouping.
- Calendar dates are `YYYY-MM-DD` in the user's time zone, taken from the device at first run and stored.

**Balances are signed.** What you have is above zero, what you owe is below. Screens never show the minus on a card or loan; they say "owed".

**Four kinds of entry, one rule.** Money leaves one account, arrives in another, or both. Cards, loans, savings and people are all accounts, so this is the whole rule, and every total in the app is added up from it.

| Kind | From | To | Spending | Income |
|---|---|---|---|---|
| Expense | − | | + | |
| Income | | + | | + |
| Refund | | + | − | |
| Transfer | − | + | | |

Everything else is a use of these four:

| What happens | Recorded as |
|---|---|
| Lunch paid by card | Expense from the card. You owe more. |
| Card bill paid, cash taken out, money moved between banks | Transfer |
| Money put into savings or an investment, or taken back | Transfer to or from an account that is set aside |
| Loan payment, or a new loan paid to you | Transfer to or from the loan. A new loan is not income. |
| Lent, borrowed, paid back | Transfer to or from the person |
| You pay for something and someone will pay you back | Transfer from your account to that person, with the category kept as a note |
| They will not pay it back | Expense from the person, in that category. No money of yours moves now. |
| You need not return it | Income to the person's account |
| A fee or interest on a card | Expense from the card |

- The app names a transfer from its two sides, such as "Everyday card bill paid". The name is worked out each time, not stored, so renaming an account renames it everywhere.
- A transfer needs two different accounts. An amount is always above zero; the kind gives the direction.
- **Saved, lent and paid to loans** are how much those accounts changed through **all** their entries, not only transfers: the accounts set aside, the people, and the loans without their calculated interest. So moving money between two savings accounts is not saving, and a loan to a friend that you write off is counted as spending once.

**Items and occurrences**

- An item is any entry that repeats weekly, monthly or yearly, every N, or happens once on a day to come: a bill, subscription, income or loan payment, but also a monthly SIP or a repayment you owe a friend. It names its accounts, so the horizon knows where the money leaves.
- Changing an item's amount or day applies from its next date after all that is settled. A date that is open before one that was paid or skipped ahead keeps its old amount, and the form says so before you save. A new name or category holds at once. The app ends the old item and starts a new one in the same series, so past months keep their figures and their start dates. A day that a month lacks falls on that month's last day.
- Each occurrence is **open** until it is settled as **paid** or **skipped**. Open bills are always counted as coming, dated today if overdue. A skipped one never comes back.
- The day after its due date, an open bill is settled as paid and marked **assumed**. You can edit it, or skip it.
- A loan takes no more than is owed on it. **A payment that was due on a day that is over, and on which nothing was owed, stays open**, as what cleared the loan may turn out not to have been made. No figure counts on it. When you say that something planned out of that loan was made, by that loan, also what pays somebody back, whichever day you name, such payments are skipped in the same change, and one Undo takes back both. What time has settled by then for that loan is settled first. Without it they would pay back what the loan gave, and less would be left than was said. A transfer that time settles by itself is among what was counted, so for that one nothing is skipped. What a friend is to pay to the loan stays open.
- Money planned out of a loan that waits for your word counts as given today, with the interest that it has cost if it was given on its own day. When it goes to one of your accounts that count, only the arriving is left out until you confirm it: the loan is owed it, or its next payment would take more than was said.
- Income is never assumed. Someone has to confirm it, or add a matching entry. Until then, income due **today or earlier** is left out of safe to spend and the short-of-cushion card, and is drawn on the horizon as a lighter line. Income due later is part of the projection, but joins no balance until it is confirmed. What a person is to pay you, back or into any of your accounts, is never part of it, whatever its day: it is a lighter line from its day on, until you say that it is there.
- **Any item that brings money into an account that counts from one that does not** follows the same rule as income: a friend paying you back, or money coming out of savings. It is never assumed, is left out once due, and gets the "It arrived" card.

**Balances**

- An account's balance = its last checked figure + the entries in and out of it that count after that check. An entry counts if its date is later than the check's, or the same day and it was entered after the check. An earlier date is treated as already in the checked figure. The one exception is a card entry moved to the next bill: it counts after that statement's check, until a later check of the card. "Entered" is when you typed it, even offline.
- **Checking the balance** ("Adjust", for cash "Count it") is on every account of yours and in the Sunday review. You enter the real figure. Three things are always so. The account shows exactly that figure, whatever you answered. No other account and nothing planned changes, except by a row that you answered. And whatever would leave too much money on the screen is asked, and has to be answered.
- **What a check asks about.** Below the figure stand the planned things that move money of that account and that it may not agree with, what goes out first:

  | Row | What the app believes | Question |
  |---|---|---|
  | A date due today or earlier that is still open | it has not happened | "Has this gone out?", or "Is this already in?" for money that comes in |
  | A date taken as paid, due in the last 5 days | it has happened | the same |
  | An open card bill, on the card and on the account that pays it | not paid | "Has this been paid?" |
  | A card bill taken as paid, due in the last 5 days | paid | the same |

  Each row starts with what the app believes, so whoever only types the figure and saves stores one check and nothing else. A row **has to be answered** when the figure differs from what the app showed in the direction that a mistake there would give, by at least half of its amount. Then nothing is chosen, and Save waits. Dates of the next 5 days, and card bills taken as paid longer ago, are only listed when they have to be answered. An open card bill is left out while a planned transfer to that card is listed, as they are the same money. So is a transfer to a card that needs another answer first.
- **What an answer to a row does.** All of it is stored in one change with the check, and one Undo takes it back. What time has settled by then is settled first, as if the half-hourly job had just run, so an answer changes nothing about another payment.
  - *It has happened, and the app did not know:* it is paid, and counts as before the check. What goes out has the day of today. What comes in has its due day, but today if either account was checked after that day or if the day is still to come. A card bill is paid with what is left of it.
  - *It has not happened, though the app took it as paid:* it is open again, and is never taken as paid again without a word.
  - *The app was right:* nothing is stored for it. An open date of today is taken as paid tomorrow, as always.
  - *A payment of the checked loan was due on a day that is over, on which nothing was owed:* it is skipped with the check, also when somebody had opened it again. From the new figure it would count as missed. The same is so for a loan that an answer is about, as without the payment that was not made this one would be taken. What somebody opened again stays open there, unless the answer is that this loan has given something. Each day is looked at for itself: two that wait can both be missed, though together they are more than was owed.
  - *The other account of a transfer was checked today too:* "Was this before you checked?" is asked for that one, with No chosen.
- The gap between the figure and what the account would have shown after the answers is kept for information and never added to anything.
- For a card or loan you enter what it says you owe. The rule is the same.
- **Entries typed after a check on the same day.** The app asks one question, "Was this before you checked?", with No already chosen. Yes means the figure included it. A transfer asks once for each of its accounts that was checked that day. When an account was checked on another device after the form was opened, saving is refused and the question is there. First run says "Enter what you have right now. No need to add what you already spent today."
- Counting cash replaces the figure and is not spending.
- **Cash can show below zero.** That means a withdrawal was not recorded. The app still saves the entry, and Accounts asks "Did you take cash out?" While that cash account counts as spendable, safe to spend stays right in the meantime, because a missed withdrawal makes the bank look too high by the same amount. If you check the bank first, and it has less than expected after all answers, the app offers the rest as the missing withdrawal: "Did you take out ₹2,000 in cash?" Nothing is chosen, and it may stay so. A yes is about that amount and that cash account: after another figure it is asked again. It is dated the day before the check, or today and before the check if the cash was counted today, so it is not taken off twice.
- **Money set aside** is what you have put in, not what an investment is worth today. You can correct it at any time.

**Payday and safe to spend**

- Payday is the next open date, tomorrow or later, of the item marked as main income.
- **Window** = today to the day before payday.
- **Spendable** = every account that behaves as "Money I can spend", except those switched off. Money set aside is never included.
- **Lowest** = the lowest projected spendable balance in the window, **leaving out card bills**, planned transfers to a card, and items due from accounts that do not count. What cards need is counted once, in the next line. A planned transfer to a card takes the place of that much of its bill on the horizon, when it pays that bill.
- **Set aside for cards** depends on one setting, "Card bills are paid from". A card whose usual payer does not count needs nothing here, and "How?" names it. A bill that is out goes by the account that it was made for, and the rest by the account that pays the card now. When only one of the two counts, "How?" says what the other one pays.
  - *Money I have now* (the default): for each card, what is owed now + items due on it in the window, never below zero, added up.
  - *My next salary*: only what is left to pay on card bills due inside the window. Later ones wait for the window that holds them. The figure reads higher, and "How?" says which bills it has left for your salary.
  - Either way, and for every card, what you have planned to pay it inside the window from accounts that count is in that amount only as far as it pays something that is owed on its day. What is over is set aside on top. ₹3,000 owed, due on the 5th, and ₹1,000 planned for the 12th: ₹4,000 is set aside. That holds for a card whose usual payer does not count too, because this money will leave an account that does. A payment planned from any other account changes nothing here before it is made. It only leaves the rest of a bill of its own account open, as said below.
  - So the amount is what the horizon shows leaving the accounts that count for this card, up to payday or in all, and never less than what they owe now.
- **What becomes of a card bill in the days ahead.** The horizon and safe to spend share these rules, and each morning the app says the same as it said the day before, when nobody did anything.
  - A payment before the statement only makes the bill smaller. One after it, up to the end of the bill, pays the bill that is open on its day, whichever account that one was made for.
  - A bill without a payment is taken as paid once its due day is over. A payment planned for later pays nothing of it, so it comes on top.
  - A bill **waits** for a person when it is late, when a part of it was paid, or when it is known not to have gone out. It leaves on its due day, or today when it is late, less what is planned to pay it. At the next statement what is left of it goes on the next bill, and is over with that one, unless a part of that one is paid too.
  - A bill that does not wait leaves the account that it was made for. What waits goes to the account that pays the card by then: a late bill of Savings is on the next bill of the main bank, so it counts from the start. Between two accounts that count, the one that pays the card by then is the one that is warned when it is short. The other way round it stays with the main bank, which is still asked for it, and is freed once Savings have settled it.
  - A planned payment that the app will have to ask about, because its bill or the one before was taken as paid, leaves on its day and lowers what the card owes, but pays no bill before somebody says so. The rest of the bill leaves on its due day. While the question is open the app keeps both, the payment and what it has taken for the bill, so the figure can be lower until it is answered. After "This is the bill", "The earlier one" or "Skip" it is what was said before. After "not for the bill" it is lower by the payment, which is credit on the card then. The same is so when somebody says that it went out only after the bill was due, as the whole bill was paid by then, or when they had looked at the card since. So Home fills in the day that it was planned for, unless somebody saw since that it had not gone out: they said "Not yet", or checked one of its two accounts. For a payment of more than a year ago it is today. It is also lower when the answer says that a bill of the past was not paid, and that money does not come back to an account that counts. What is planned after it by accounts that do not count is not relied on.
  - So while a bill waits, later days may turn out higher than was said, and never lower.
- **Safe to spend** = max(0, lowest − set aside for cards − cushion). Below zero, show ₹0 and "₹X short on Tuesday", or "₹X short once your card is paid" when the spendable balance alone would have been enough.
- Per day = safe to spend / days from today to the day before payday, rounded down.
- **Left today** = today's share − today's everyday spending. Today's share = (lowest − set aside for cards − cushion + today's everyday spending) / the same days, rounded down and never below zero. It uses the figure **before** it is held at ₹0, or overspending would make the share grow. Refunds are not taken off "today's everyday spending" here. Adding today's spending back stops the share from shrinking each time you buy something. Bills are left out, because they were set aside already. Only entries that lowered safe to spend are added back, so an account that does not count is left out, and so are cards when their bills wait for your salary.
- **Money in one account cannot pay a bill from another.** Each bill, card and loan names the account that pays it. If spendable is enough but one account alone, this time with card bills on their due days, would go below zero before payday, a decision card says "Salary account will be ₹X short on Tuesday. You have it in Home account." and offers the transfer.
- **Main income due but not confirmed:** the window becomes the next 7 days. The caption says "Salary not in yet, covering the next 7 days". Once skipped, the window runs to the next payday.

**Credit cards**

The rules assume that cards, one or several, are cleared in full. So card spending counts as spent **the moment it happens**, not when the bill is paid **(my call)**. A ₹240 lunch lowers safe to spend by ₹240 at once, whether the bill falls before or after payday. The alternative, waiting for the bill, would show a comfortable figure while the cards fill up. Anyone who pays the bill from the next salary can choose that in Settings.

- Each card has its own statement day, due day, bills and paying account. Nothing below is shared between cards.
- **This bill:** what was owed at the end of the statement day. Until you confirm it against the real statement it is worked out from the entries, so correcting an old entry corrects the bill. It leaves the paying account on the due day. The "Card bill ready" card asks if it matches the real statement. Entering the statement's amount also acts as a card check at the end of the statement day, so what is owed moves with it. A later card check wins. If the real bill is lower than the app's figure, the app lists card entries from the five days before the statement day: "On this bill?" Any you untick go on the next bill and stay owed, because shops often charge the card a day or two late.
- **The bills of a card are worked out from the facts, from the start, every time.** The facts are the entries of the card, the checks of it, and two answers of a person: "This is not for the bill" about a transfer, and "It has not gone out yet" about a bill. What the app assumed is no fact: it follows. So the order in which things were typed changes nothing within the last two bills.
- **One bill at a time.** A bill lives until the end of the next statement day. What is not paid by then is on the next bill, as in a bank. So at most one bill of a card is open. A new statement or due day holds from the day it is changed on; the bills before keep theirs.
- **What there is to pay** = the least that the card owed at the end of any day since the statement day, had nothing been moved to it, and never below zero. It counts up to the due day for a bill that is taken as paid, and up to today for one that is open. So a refund takes back first what was bought since, and then lowers the bill.
- **Left to pay on a bill** = what there is to pay, less every transfer to the card in the time of the bill, unless somebody said that it is not for the bill. It is never more than the card owes now. Paying part of it leaves the rest due.
- Checking the card, or the account that pays it, lists an open bill with "Has this been paid?", because it is easy to pay in the bank's app and forget to record it.
- **Next bill:** everything charged since, plus card items due on or before the next statement day. It grows as you spend.
- The horizon draws both on their due days. "How?" lists each card on its own line.
- A card bill is assumed paid the day after it is due, with all there was to pay, unless somebody recorded a payment of it or said that it has not gone out. An assumed payment never stands beside a recorded one. After a part payment the rest stays open and waits for a person. "Pay bill" opens a transfer to the card with the amount filled in. It pays down the open bill, or takes the place of the assumed payment, early or late. A payment lowers the paying account and what is owed by the same amount, and is not counted as spending again.
- **Every transfer to a card with a bill** shows "This is the bill" with a switch. It is on for an open bill. For one that was taken as paid it has to be answered. Deleting an assumed payment, or changing it so that it does not pay the bill any more, says "It has not gone out yet". Any other change makes it a real payment. Deleting a real payment is the same as never having typed it.
- A card in credit, after a large refund, sets nothing aside and adds nothing to safe to spend.
- Not covered: interest, minimum payments and instalments on a card. A balance you are not clearing moves to a loan account (4.5).

**Loan balance** is calculated from the last checked figure, monthly interest, and every transfer to the loan since, on its payment day or not. Interest is added by the calculation, not as an entry: once a month on the payment day, before that day's payment, as balance × yearly rate / 12, rounded to the paisa. A first part month is charged by the day, as balance × yearly rate × days / 365. A new rate or day holds from the next payment on, and what was added before stays. The old terms go on until the day on which the new ones begin, also while nothing is paid: when the payment day is moved, the month up to the old day is added by the old terms, and the days after it by the new ones. The last payment is capped at what is owed. At zero, payments stop being assumed and the "Loan cleared" card appears. Lenders differ slightly, so a check of the loan corrects it. Without a rate, it is treated as zero and the payoff date says so. Editing or skipping a payment corrects it.

**Spending** (month and week) = expenses less refunds, from any account. Settled bills and subscriptions are expenses. Transfers never count. **Everyday spending** is the part not settled from a bill or subscription. A usual day = everyday spending this month / days so far, counted from the day tracking started if that is later. It shows after seven days.

**The money month**

- By default it runs from payday to the day before the next one **(my call)**, so a salary sits with the spending it pays for. Settings can start it on the 1st, or on any day up to the 28th. The 1st is also used when there is no monthly main income.
- It starts on the salary's **due** date, even if the money arrives early or late. A salary confirmed for that due date belongs to the month it was due in. So entries never jump between months.
- It is named after the 16th that falls inside it: 30 November to 30 December holds 16 December, so it is December. Every calendar month's 16th falls in exactly one money month, whichever day it starts, so no name repeats or goes missing.
- Months before the first known payday use that same day of the month.
- It affects totals, budgets and charts. It never affects safe to spend.

**Budgets** are advice. They never change safe to spend, and going over one sends no notification. Left = budget − spending this month. "Of it for bills" is open bills and subscriptions due before the month ends.

**Goals.** A goal has a target and a monthly amount. What it has = its opening amount + money set aside for it − every entry that took set-aside money out for it, whether moved back or spent straight from savings, ± corrections. All goals together can never hold more than your set-aside accounts do together. Whenever any change, edit or balance check would break that, the app asks which goal it came from and stores the answer as a correction, in the same commit, so one Undo takes back both. Without an answer nothing is stored, and what was typed stays. What it has is one plain sum, so no order of days or of typing changes it. When more was taken out for a goal than was put by, the sum is below zero and the goal holds nothing: the rest comes out of what is in no goal, the app says that it holds nothing now, and nothing is stored for it. What is put by next covers that first, and the goal says so. A figure that you give yourself, zero as well, is what it holds from then on, and covers what it was short. An answer can be asked only of a person, so a planned payment that is assumed at night is stored as it is. If the goals then hold too much, Plan says by how much and asks there, and until somebody answers no goal says that it is reached or what is left. When an account changes between "can spend" and "set aside", each goal keeps what it holds. A goal that ends holds nothing, and what it held is free again; it can be opened again. The monthly amount is a suggestion: it is not set aside until you move it, or until you make it a repeating move.

**Lent and borrowed.** Each person is an account with a signed balance. Above zero, they owe you. Below zero, you owe them. So paying back too much simply turns the figure around, and later corrections need no special case. "Call it even" records the rest as an expense from that person, or as income to them. What repeats between you would then turn the balance round, so the sheet names it and it ends in the same step; one Undo takes back both. People never count in safe to spend, however much they owe you, and money that a friend is yet to pay back is not counted on before it has come. When you lend or borrow, the form offers a day to pay it back, which puts the repayment on the horizon. Each person has a page with what is open, what is planned and every entry.

**A planned repayment** is a transfer that happens once, between one account of yours and one person, and brings what is open closer to nothing. It says an amount and a day, for no more than what is open and has no day yet. Every entry that moves that balance the same way, stored after it was planned, is a payment of it, by whatever form; nobody is asked which plan it is for, and no link is stored.

- *Left* = the amount less its payments. Each payment goes to the plan with the earliest day among those that were there by then, and what is over to the next. All plans with one person together are never more than is open now, and the latest gives way first.
- It is worked out each time. So a payment that is corrected, deleted or undone changes what is left by itself, and borrowing more changes nothing of it.
- Time never pays it. From its day on a card asks, what is left leaves today, and of money that a friend owes you no figure counts before you say that it arrived. After a part the card is quiet for 3 days.
- "Skip" ends it for good, until Undo. What was paid of it by then pays no other plan.
- Changing its day, name or payer keeps what was said. Where the new day would give payments to other plans, only the rest moves: what was paid stays on the old day, and waits there again when it turns out not to have been paid. Another amount, person or direction, or that it repeats, is said anew from that moment on.
- An amount that the app filled in, for all that is open or left or for a loan's payment, is worked out again when it is saved. When it is another amount by now it is refused, and the form shows the new one. An amount that somebody typed is taken.

**Worked example,** with "Money I have now". Accounts that count hold ₹38,400. Bank bills of ₹20,967 before payday, so the lowest is ₹17,433. Cushion ₹10,000. (The prototype starts from ₹41,361 in four accounts and ₹2,961 owed on two cards, which gives the same ₹7,433.)

| Card | Lowest | Set aside | Safe to spend | A day, six days |
|---|---|---|---|---|
| Nothing owed | ₹17,433 | ₹0 | ₹7,433 | ₹1,238 |
| ₹3,000 owed, bill due after payday, ₹649 subscription on the card this week | ₹17,433 | ₹3,649 | ₹3,784 | ₹630 |
| The same, but the ₹3,000 bill is due before payday | ₹17,433 | ₹3,649 | ₹3,784 | ₹630 |

Rows two and three must match: safe to spend cannot depend on which side of payday the bill falls. A second test: a transfer between two accounts that count never changes safe to spend, and neither does changing when the month starts, nor paying a card, in full or in part, from an account that counts, if its usual payer counts too and no larger payment is planned. A transfer to an account that does not count lowers it, and the screen says so. A third: bank ₹20,000, rent ₹5,000 today, ₹20,000 of income on day 3 and ₹8,000 on the card gives ₹0 whichever day the bill is due. A fourth: splitting the same money over two banks, or the same debt over two cards, gives the same answer as one of each. With "My next salary", rows two and three differ on purpose: ₹7,433 and ₹4,433, because the subscription lands on a later bill. With that setting, paying a bill that is due after payday lowers safe to spend, because the money has left early.

## 6. Architecture

One Cloudflare Worker serves everything. Next.js builds the interface into fixed files (`output: 'export'`), which Cloudflare delivers without running any code. A small API, written with Hono, answers `/api/*` and is the only part that reads the D1 database. TypeScript throughout, pnpm, latest stable versions when building starts.

| Part | Tool | Job |
|---|---|---|
| Pages | Next.js App Router, static export | Layouts, routes, code splitting, link prefetching |
| Interface | shadcn on Base UI, Tailwind, Motion | Components and movement |
| Server data in the browser | TanStack Query | Loading, refreshing, instant updates with rollback |
| Interface state | Zustand | Chosen day, open sheet, draft entry, lock state. Never server data. |
| Checking input | Zod | One schema per input, shared by form, API and types |
| API | Hono on Workers | Routing only. Rules live in the modules. |
| Data | D1, Drizzle | Tables, migrations, queries |
| Passkeys | SimpleWebAuthn | Checks fingerprints and faces |

All are free and open source, apart from Cloudflare's own free plan.

### Layers

```
src/
  app/                  Next.js pages and layouts. No data, no rules.
  modules/
    money/  health/  ideas/  documents/  the four areas
    timeline/                            horizon and safe to spend
    decisions/  entry/  review/          work across areas
    settings/                            settings, undo, export, delete, notifications
    access/                              sign-in, MPIN, lock, recovery
      domain/           rules, types and input schemas. Pure functions.
      application/      use cases, and the ports they need
      infrastructure/   D1 readers, push, passkeys
      ui/               this module's screens and components
  components/
    ui/                 shadcn, as its CLI writes it
    patterns/           our reusable components, built from ui/
  client/               API calls, query keys, Zustand stores, offline queue, service worker
  platform/             database client, tables, commit, clock, crypto
  shared/               money and date types, errors, ids, route contracts
  server/               Hono routes, defineRoute, container, scheduled jobs
worker/index.ts         hands /api to server/; runs the scheduled job
```

A module has only the folders it needs. Reminders live in `timeline`. Each folder has an `index.ts`, and other modules import that file, never what is behind it.

**The import rule.** Dependencies point inwards, and a lint check fails the build if one does not. Everything may import `shared`.

| Folder | May import |
|---|---|
| `shared` | Nothing |
| `domain` | Other modules' `domain`. Runs anywhere. |
| `application` | Any `domain`, and other modules' `application`, without cycles. Names what it needs as a port. Never mentions D1, Hono, Next.js or React. Server only. |
| `infrastructure` | Its own `application` ports, any `domain`, and `platform`. Only `server/container.ts` imports it. |
| `ui` | `components`, `client`, any `domain`, other modules' `ui`. Never `application` or `infrastructure`. |
| `components` | Nothing else |
| `client` | Any `domain` |
| `app` | `ui`, `components`, `client`. Never `server`: a page cannot reach the database. |
| `platform` | The types of any `domain`. The one place that knows how D1 is opened and how a commit is stored. |
| `server` | `platform`, any `application`, `infrastructure` and `domain`. No rules, and no SQL outside `infrastructure` and `platform`. |
| `worker` | `server` only |

`domain` has no framework code, so a native app could reuse it later.

### What SOLID and DRY mean here

| Principle | In this app |
|---|---|
| Single responsibility | A route reads the request, a use case does one thing (`settleItem`), a reader fetches, one commit stores. |
| Open for extension | Accounts, account types and categories are rows, so adding one needs no code. The four account behaviours are four small `Behaviour` files, and no other code asks "is this a card?". Each decision card is one `DecisionRule`, each typing rule one `EntryRule`, and each option one `SettingDefinition` that the Settings pages are drawn from. Adding one means adding a file and listing it, not editing a long switch. |
| Substitution | Every port has an in-memory version. Both pass the same contract tests, so tests can trust the fast one. |
| Small interfaces | Ports are shaped by the use case. Safe to spend asks for a reader, so it cannot write. |
| Dependency inversion | Use cases receive their ports, including the clock. `server/container.ts` is the only place that builds the real ones. |
| DRY | One Zod schema per input gives the form its checks, the route its checks and TypeScript its type. One function, `effect(entry)`, says what an entry does to each account, and balances, charts, undo and the preview all use it. One route wrapper does access, validation and errors. One token file feeds every component. |

Limits, to keep it simple: a port only where something outside the code sits behind it; no base classes; no general-purpose repository layer; two similar pieces stay separate until a third shows what they share.

### Components

- **shadcn** on Base UI, its current default, with Tailwind. `components/ui` is changed through tokens and variants, so shadcn updates stay easy.
- **`components/patterns`** holds our own reusable parts. Module screens are composed from `ui` and `patterns`, and contain layout, not new visual styles.

| Need | Built from |
|---|---|
| Add sheet, item sheets | `ResponsiveSheet`: shadcn Drawer, drawn as a dialog on desktop, so that turning a tablet keeps what was typed |
| Lists | `ListRow`, `AreaDot`, `Amount` |
| Settings and first run | Field, Input, Select, Switch, ToggleGroup |
| Extra loan payment | Slider |
| Weight and balance | `Stepper`, made of Buttons |
| Weight, sleep, income and category charts | `TrendLine` and `PairedBars` on one `ChartFrame`, drawn as SVG. shadcn's Chart brings a library of about 100 KB, a third of the size budget, for shapes this simple. |
| Money tabs, filters, small choices | ToggleGroup |
| Budgets | `Meter` on Base UI's Meter |
| Category, account and icon pickers | `CategoryGrid`, `AccountPicker`, `IconGrid` of Buttons |
| Accounts, types, categories, measures | `ListEditor`: one component for the list, New, and Reorder; each list supplies its row and its form |
| Desktop navigation | `SideNav` |
| Delete everything | AlertDialog |
| Undo | Toast |
| Loading and empty | Skeleton, Empty |
| MPIN | `PinPad`: keys and dots, without a field that a browser could remember |
| Adding and editing money | `EntryScreen`, made of `AmountDisplay`, `Keypad`, `CategoryGrid`, `ChoiceRow` and `AccountPicker`. The keypad and `PinPad` share one key component. |
| Other forms on Add | Field and Input. `EntryPreview` for the typed line. |
| More menu | `ResponsiveSheet` with `ListRow` |
| Ours to build | `Horizon`, `Skyline`, `SplitBar`, `WalletStack`, `DecisionStack` with `SwipeCard`, `TabBar`. shadcn has no equivalent. They use its Button and Card, and the same tokens. |

- Motion for drags and springs, CSS for the rest.
- shadcn's defaults look like every other shadcn app. The design system's colours, type, radii and spacing replace them in the token file.

### Data flow

- **First view:** the page is a fixed file, so it appears at once with the lock or a skeleton. After unlock, one request, `/api/home`, brings everything the home screen needs. The page's address and code are public and contain nothing personal.
- **Pages are fixed files,** so no address contains an id. A category opens as `/money/category?id=…`, and the id is read in the browser.
- **Six-month charts** are added up by the database with one grouped query, so the API handles a few dozen rows and not a few thousand. "Over time" works backwards from each account's nearest later balance check through its monthly totals, so a month you checked shows the figure you checked. Loans use the loan calculation, interest included.
- **After that:** TanStack Query holds the data, refreshes when you return to the app, and updates at once on a change, rolling back with a message if the server refuses. Locking clears it from memory.
- **Lists** (accounts, types, categories, people) come in one request and are shared by every screen, so the Add screen opens at once.
- **Zustand** holds only what the interface needs to remember. If a value came from the server, it does not belong there.
- **Writes:** always through `/api`. Offline entries need an address that stays the same after an update, and one route for writes beats two.
- The browser runs the same `domain` code as the server, so dragging the horizon and showing what an entry will do need no network.
- API answers are sent with `no-store`. Nothing personal is cached by Cloudflare or the service worker.

### Data

D1 is SQLite. Drizzle defines the tables and writes the migrations. Ids are UUIDs, money is whole paise in an integer, dates are `YYYY-MM-DD` text, moments are integer milliseconds. Foreign keys and check constraints are on. Tables that can be edited have `version` and `updatedAt`.

| Table | Fields | Index |
|---|---|---|
| `settings` (one row) | Used in rules: timeZone, cushion, monthlyBudget?, budgetsOn, monthStart (`payday` or 1 to 28), cardsPaidFrom (`now`, `next`), payAccountId, incomeAccountId, heightCm?, bmiScale, weighDay?, lockAfter, trackingSince, nudgeAt?, billNoticeDays, quietHours, typeWords, lastNotice (date, card keys), lastNudge, lastReviewNotice. Used only to draw: `look` and `layout`, as JSON checked by Zod. | |
| `data_state` (one row) | generation, revision | |
| `account_types` | name, icon, behaviour (`spend`, `aside`, `card`, `loan`), cash (money moved there was withdrawn), position | name unique |
| `accounts` | holder (`me`, `person`), typeId? and behaviour? (both none for a person, and the behaviour always that of the type), name, colour, position, counts, closedAt?, statementDay?, dueDay?, limit? and paidFromId? (cards only) | name unique among open ones of the same holder |
| `categories` | kind (`out`, `in`), parentId?, name, icon? (a smaller one has that of its main one), starter? (the key the code knows a starting category by), budget?, position, hidden | name unique among visible ones with the same kind and parent |
| `category_words` | kind (`out`, `in`), words (of a note, folded like a name), categoryId. Taught by corrections, at most 500, the oldest go first. Rows of their own, so that Undo of an entry takes back only what that entry taught | kind and words unique, categoryId |
| `balance_checks` | accountId, amount, date, checkedAt, gap, ofStatement (it came with a card's statement) | account, date, checkedAt |
| `transactions` | kind (`out`, `in`, `back`, `move`), accountId (where it leaves, or arrives for `in` and `back`), toAccountId? (`move` only), amount (above zero), date, enteredAt, note, categoryId?, goalId? (only where it changes what is set aside), assumed, beforeCheck, toBeforeCheck, nextBill, notForBill (a transfer to a card that somebody said is not for its bill), itemId?, importId?, maybeItemId?, maybeDate?, personSince? (since when it moves what is open with a person this way), clientId? | date; account, date; to account, date; category, date; since a person, in part; clientId unique |
| `goals` | name, target, monthly?, opening, position, status (`active`, `ended`) | name unique among open goals |
| `goal_corrections` | goalId, amount (signed), date, balanceCheckId?, keeps (made by a new account type, so that the goal holds what it held) | goal; balance check |
| `items` | seriesId, entryKind (`out`, `in`, `move`), label (`bill`, `subscription`, `income`, `loan`, `move`), accountId, toAccountId?, goalId?, name, amount (above zero), since? (when a repayment was planned with this amount, null for everything else), until? (when it ended; what was paid by then stays of it), categoryId?, rule (including `once`), startsOn, endsOn?, isMainIncome, trialEnds?, tracksUse, cancelUrl?, rateBps? (loan payments only), status (`active`, `ended`), clientId? | status; clientId unique |
| `settlements` | itemId, date, result (`paid`, `skipped`, `reopened`), transactionId? (`paid` only, and always), pastSettled (every date before it was settled for good when it was stored, so a read can start there) | item, date unique; transaction unique |
| `card_statements` | accountId, statementDate, dueDate, endsOn? and paidFromId? (its last day and who paid it, once the terms of the card changed), amount, confirmed, reopened, transactionId? (not used) | account, statementDate unique |
| `usage` | itemId, weekOf, count | item, weekOf unique |
| `imports` | file name, rows, rows done, rows done today, date | |
| `measures` | name, unit | name unique |
| `measurements` | kind (`weight`, `waist`, `sleep`, `own`), measureId? (`own` only), value (grams, millimetres, minutes, or hundredths of the unit), date, clientId? | one a day for each kind, and for each own measure; clientId unique |
| `ideas` | title, effort, impact, stage (`now`, `next`, `later`), returnsOn?, clientId? | stage; clientId unique |
| `reminders` | title, area (`health`, `ideas`), date, doneOn?, clientId? | date; clientId unique |
| `documents` | name, endsOn, clientId? | endsOn; clientId unique |
| `decisions` | id (the key of the card), quietUntil, amount? (what was missing when "Got it" was said). What was put off. Every other answer is in the rows that it changes. | id; quietUntil |
| `changes` | label, list (each row before and after), undone, revision (what `data_state` had after it; only the last one can be undone) | |
| `reviews` | date, steps done | date unique |
| `push_subscriptions` | deviceId, endpoint, keys | endpoint unique |
| `owner` (one row) | id, codesSavedAt? (empty until "I have saved these" was ticked for the newest codes) | |
| `passkeys` | credentialId, publicKey, signCount, transports, name, lastUsedAt | credentialId unique |
| `devices` | tokenHash, name, expiresAt, unlockedAt?, lastReportAt, lastTouchAt, wrongPins | tokenHash unique |
| `used_once` | kind (`grant`, `challenge`, `recovery`, `owner`), key (a hash or an id), usedAt | kind, key unique |
| `quiet_jobs` | name, revision, day: when a scheduled job found nothing to do, so that it waits for a change or the next day | name unique |
| `grants` | tokenHash, kind (`set-up`, `recovery`, `fresh`, `export`), deviceId?, recoveryCodeId?, expiresAt | tokenHash unique |
| `pins` (one row) | hash, salt; `updatedAt` is when it was chosen | |
| `recovery_codes` | hash; a used one is in `used_once` | hash unique |

- **A person is a row in `accounts`,** because the sums are identical and a transfer can then point at either with one foreign key. The interface never calls a person an account, and people never appear under "Paid with".
- **Check constraints** hold the shape: `toAccountId` exists for `move` and only then, and differs from `accountId`; a category's parent has the same kind and no parent of its own (checked in the use case, inside the same commit); amounts are above zero.
- **An entry points at the most exact category chosen.** Totals for a main category add its own entries and those of its smaller ones.
- A row brought in from a file gets a `clientId` made from its contents and its count among identical rows, so a repeat is refused and a real second cup of tea is not.
- `maybeItemId` holds a possible match for an entry that arrived from offline, until you answer its card.
- `balance_checks` store the signed figure, so what you owe is below zero.
- A loan's payment, its day, its rate and the account that pays it live in its `items` row only, so the horizon and the payoff date cannot disagree. When one of them changes, the row before it keeps what was charged until then.
- **Names are compared as a person reads them:** without spaces at the ends, capitals or invisible signs. An emoji makes another name. The compared form is stored beside the name.
- **Names are unique only among what is in use,** through partial indexes, with main categories indexed apart from smaller ones because SQLite treats two empty parents as different. Creating a name that a closed account or hidden category has offers to bring that one back.
- Rows that history needs are never deleted: an account is closed, a category hidden. Foreign keys refuse a delete that would orphan an entry, even if the interface got it wrong.

Calculated, never stored: balances, occurrences, projections, safe to spend, left today, set aside for cards, monthly totals, what a goal holds, the name of a transfer, waiting cards, cost per use, BMI, payoff.

- A `cardKey` names the question. Most include the date, such as `document:<id>:30`, so an answer never hides a later one. Two are deliberately wider: `use:<itemId>`, so "Keep it" stays quiet for 90 days, and `short`, which stores the shortfall it was answered at.
- **Writes that belong together** commit together. A use case works out its full list of changes and hands it to one port, `commit(changes)`. The D1 version turns the list into a single `batch`, which stores all of it or none. Ports for reading never write. D1 has no open-ended transactions, so this is the one way to change data.
- **Undo:** each change stores the rows as they were. Undo holds only while nothing else was stored since, whatever it is, and then puts back exactly what was there, with everything that followed from the change, such as the assumed payment of a card bill. Otherwise it says so and does nothing. An update that matches no rows does not make a D1 batch fail, so the batch starts with a statement that does fail when a `version` has moved.
- **One after the other.** Every commit raises `revision` in `data_state`, and fails if it has moved since the request was let in. Nothing has changed then, and the browser sends the request again, so sign-in is checked again too. So a decision made from several rows, such as "this is not the last passkey" or "the goals fit into the savings", still holds when it is stored.
- **Guards.** The same failing first statement protects anything that may be used only once: a grant, a recovery code, a challenge, becoming the owner. Two requests racing for one grant cannot both win. Single conditional updates, such as counting an MPIN try, unlocking with the MPIN or reporting a touch, go through a small `AccessStore` port that says whether a row changed. They stand alone: a request that makes one never commits as well, so one MPIN entered is always one try.
- **Backups:** on the free plan D1 can restore to any minute of the last 7 days. The copy you keep yourself is the real backup, so the Sunday review offers one each month.

### Routes

One wrapper, `defineRoute`, handles every `/api` route: session, unlocked, origin check on writes, Zod validation, use case, and one error shape. A route opts out of a check by name, and a test lists every route that does. Limits from 4.3, and the rules about closing accounts and changing types, are checked again here.

- Read: home, lists, money month, six-month totals, one account, entries (search, filters, 40 at a time), health series, ideas, documents, current review, settings, export
- Write: add entry; save or remove a transaction; save, cancel or settle an item; confirm a card statement; pay or reopen a card bill; save a reminder, measurement or setting; log use; save, reorder, close or hide an account, type, category or measure; save, end or open a goal again; say what goals hold; settle with a person; pay a loan faster; move what a card owes to a loan; bring in or remove a file; move an idea; renew a document; answer a decision; check a balance; save a review step; undo; delete everything
- Access: sign in, unlock with MPIN, stay active, lock, sign out, set MPIN, passkeys, devices, recovery

### Sign-in and lock

- **Passkeys are checked by SimpleWebAuthn, and the session is ours.** An earlier draft used Better Auth. With one owner, no passwords and no other sign-in methods, most of it would sit unused, while the MPIN, lock, devices and recovery were ours already. The part we write is small, and it is the part most worth testing. Everything is in `modules/access`.
- **A session is a row in `devices`.** Sign-in makes a random 256-bit token. The cookie holds the token, and the database holds only its hash. Signing out deletes the row.
- **Challenges** are random, expire after five minutes, and are signed with their purpose and device, so one issued for unlocking cannot be used to add a passkey. They are not stored when issued. Once a passkey check succeeds, its challenge is recorded as used, in the same batch as the change it allows, so it cannot work twice.
- **Adding or removing a passkey** needs an unlocked device and a `fresh` grant, which a passkey check gives for five minutes and one action. The only other way is a valid set-up or recovery grant. Finishing either of those is a passkey check too, so it also gives a `fresh` grant, and the first MPIN can be chosen without asking again.
- **A stranger cannot write to the database.** Without a signed-in device, nothing is stored until a passkey, set-up code or recovery code has been accepted. That protects the free write limit. Both kinds of code carry at least 80 random bits, so they need no try limit, and there is no shared limit a stranger could use up to lock the owner out.
- **Becoming the owner** needs a one-time set-up code, stored as a Cloudflare secret when the app is deployed. A stranger who finds the address first cannot claim it. Set-up is open only while the `owner` table is empty. "Delete everything" removes your records but keeps the owner, passkeys and devices, so nobody can claim the app afterwards.
- **Recovery codes** use the same path. A valid code opens a 10-minute grant to create one passkey, and nothing else. Only once that passkey is saved is the code spent, every other session and open grant ended, the old passkeys and MPIN removed, and eight new codes shown. The grant remembers which code opened it. Cancelling halfway loses nothing. The set-up code works in the same order. Codes are stored hashed.
- **Passkeys** require the device to verify the person, both when created and when used (`userVerification: "required"`). The full address and origin are checked against fixed values, not against what the request says. The last passkey cannot be removed.
- **Fingerprint unlock** runs the same passkey check as sign-in on the existing `devices` row: it swaps the token for a new one, sets the unlock time and clears the wrong-MPIN count. A cookie on a locked device can do nothing except unlock or sign out.
- **MPIN check.** The try is counted first, in one conditional update that refuses a sixth, then the MPIN is compared. Guesses sent at the same time cannot get extra tries. A correct one sets the count to zero.
- **MPIN storage.** The database holds HMAC-SHA-256 of a random salt and the MPIN, made with a 256-bit key kept in Cloudflare's secrets. A copy of the database alone cannot be used to guess it. Someone holding both could try all million in seconds, and slow hashing would not change that much for six digits: it measured 15.6 ms a try against a free limit of 10, and would still fall within hours. The five-try limit and the key are the protection.
- **Staying unlocked.** While the app is visible it reports every 30 seconds how long ago the last touch was. The server works out the time from its own clock, because a phone's clock can be wrong, and refuses negative values. It treats a device as locked once that is more than five minutes ago, or the last report is older than `lockAfter`. This works even if the phone kills the app. Reporting in is one conditional update that succeeds only while the device is still unlocked, so a late report cannot undo a lock. Only a fingerprint or the MPIN unlocks.
- **Reading without touching** also counts as idle. Scrolling and moving the pointer count as touch.
- **"At once"** sends a lock request on leaving, with one minute as the server's limit in case it does not arrive.
- **Session cookie:** `__Host-` prefix, HttpOnly, Secure, SameSite=Lax, 90 days from last use. The prefix stops other Workers on the same account from setting it.

### Scheduled job

Cloudflare schedules run in UTC and India is at a half hour, so the job runs every 30 minutes and acts at the user's local time. It is safe to run twice.

- Every run: settle every open bill due before today as assumed, except those reopened by a balance check or waiting on a possible match. A planned transfer to a card, on a day for which a person would have to say whether it is the bill, may be that payment, so its date is opened for a person and never assumed. Where no run came on the morning after such a transfer, its date always waits for a person: what the card owed on that morning is not worked out later. The assumed payments of card bills follow in the same save. Then store the card statements whose day has ended. In that order. A planned repayment is never settled here; one with nothing left ends a year after its day. Most runs find nothing to do, and a missed one is caught up half an hour later.
- From 09:00: at most one notification a day, only if a card is waiting that was not there at the last notice. `lastNotice` records it before sending, so a repeated run stays quiet.
- From 09:00 the same notice also covers a bill due in `billNoticeDays`.
- At `nudgeAt`: "Anything to add today?", only on a day with no entries. `lastNudge` stops a repeat.
- Sunday from 18:00: one review reminder, if not done.
- Each run also deletes expired used challenges, grants and devices, and undo records older than a day. It does one small batch, because a free scheduled run also has 10 ms of processor time. Anything left waits for the next run.

### Offline

- Money entries and the other Add forms are saved in IndexedDB first and sent when back online and unlocked. `clientId` prevents duplicates. Waiting entries are marked.
- Figures stay visible if the connection drops while the app is open. They are not saved on the device.
- Opening the app offline shows only Add and how many entries are waiting. The MPIN and fingerprint are checked by the server, so figures need a connection. This is the cost of a lock that is real.
- **Names are kept on the phone, figures are not.** The Add screen needs your accounts and categories to work, so their names, icons, colours and order are stored on the device. Amounts, budgets and people are not. "Someone will pay me back" and the effect on safe to spend therefore need a connection.
- If an account was closed or a category hidden on another device in the meantime, the server refuses that entry with the reason, and it stays waiting until you pick another.
- An entry that was typed before "Delete everything" is refused when it arrives later. The phone that holds it asks whether to throw it away or add it.
- Waiting entries sit unencrypted on the phone until sent.
- Everything else is disabled offline, with the reason shown.
- **Matching happens on arrival.** The phone cannot offer "This is your rent" offline, so the server checks when the entry arrives. A possible match becomes a decision card, and that bill is not assumed paid until it is answered.
- A service worker holds the pages, scripts and styles so the app can open, and receives notifications. It never stores data.
- Signing out clears local data, names included, after a warning if entries are waiting.

### Notifications

Web push. On iPhone this needs iOS 16.4 or later and the app added to the Home Screen, and permission must be asked from a tap. Settings explains this and shows a prompt only when it can work. Text never includes amounts, weights or names: "Something needs a decision", "Your Sunday review is ready". Opening one still needs an unlock.

### Security

- Passkeys are tied to the web address permanently. The owner has a domain on Cloudflare, so the address can be a name on it, at no extra cost. Which one is decided at the end of step 1, before the first real passkey. The free alternative is `<worker name>.<account name>.workers.dev`, which is free, so neither name can change after the first real passkey. Cloudflare's shared `workers.dev` is on the Public Suffix List, so nobody else's site there can use this app's passkeys or cookies. Other Workers on the owner's own account share part of the address, so passkeys use the full host name. Step 0 uses a separate test Worker and throwaway passkeys.
- If every passkey and recovery code is lost, a command run from the developer's own terminal, with access to the Cloudflare account, sets a new set-up code and empties `owner`, `passkeys`, `pins`, `recovery_codes`, `devices`, `grants` and `used_once`, which opens set-up again. Your records stay. Whoever controls that Cloudflare account controls the app, so it should have two-factor sign-in.
- No analytics or third-party scripts, with a content security policy that enforces it. Next.js puts small scripts inside each page, so the build lists their hashes in the `_headers` file, one policy for each page, with no two rules matching the same address. A line there is limited to 2,000 characters. The test page needed 378 of them for its 7 scripts, and the build fails if a line gets close. API answers set their headers in Hono. Logs hold route names, ids, statuses and times only, and Cloudflare's own request logs, which would keep addresses and search words, are off.
- **A CSV brought in is treated as untrusted text:** read on the phone, limited to 5 MB and 20,000 rows, checked by the same schema as any entry, shown as plain text, and sent in batches of 100 so each request stays inside the free limits.
- Export is one JSON file with every record, or a CSV of money entries for a spreadsheet. Sign-in data, undo records and push addresses are never in it. It needs a fresh passkey check, and the whole file comes from one state of the data. In the CSV, text that starts with `=`, `+`, `-` or `@` is made safe so a spreadsheet cannot run it as a formula. Deleting everything needs typing DELETE and a fresh passkey check.

### Running it for nothing

| Free limit | Allowed | Expected use | Share |
|---|---|---|---|
| Pages, scripts and images | Unlimited | A few hundred files a day | none |
| API requests | 100,000 a day | About 600 | 0.6% |
| Processor time for one request | 10 ms | 2.5 ms for the heaviest one tried | 25% |
| Database rows read | 5 million a day | About 100,000, now that Money reads six months | 2% |
| Database rows written | 100,000 a day | About 1,000 | 1% |
| Database size | 500 MB | About 5 MB a year | 1% |
| Scheduled jobs | 5 | 1 | |

Expected use assumes 30 opens and an hour of screen time a day. It is an estimate, and step 0 replaces it with real numbers. The 2.5 ms was measured in Cloudflare's local runtime on a development Mac, with 400 rows; a passkey check took 0.3 ms and an MPIN check 0.1 ms. Cloudflare's own machines may be slower, so step 0 repeats this there, and the target is 5 ms.

- **It cannot send a bill.** The free plan has no paid overage. Past a limit, requests fail until midnight UTC, 5:30 am in India, and entries wait on the phone as they do offline. The one rule: never switch the Cloudflare account to Workers Paid for this app.
- **A stranger flooding the address** could use up a day's requests. The app would pause, not charge, and no data would be exposed. Accepted.
- **Limits belong to the whole account.** Other Workers and D1 databases on the same Cloudflare account share them.
- **Free, and why nothing else is needed:**

| Usually costs money | What this app does |
|---|---|
| Domain name | The domain the owner already has, or the free `workers.dev` address |
| SMS or email codes | Passkeys, MPIN and recovery codes |
| App store fees | A web app added to the Home Screen |
| Push service | Web push, which browser makers run free |
| AI | Written rules |
| Error tracking, analytics | Cloudflare's free logs, with ids only |
| Test servers | Tests run on the developer's computer before each release, and on GitHub's free runners for public repositories |
| Fonts, icons | Open-licence files stored in the app |

- **Settings that keep it free and closed:** only `/api/*` runs code (`run_worker_first`), unknown addresses return a fixed 404 page instead of starting the Worker, and public preview addresses are off (`preview_urls: false`), because an old version would otherwise stay reachable.
- One Worker and one D1 database for the real app, a separate pair for testing, and a local D1 for development. The database is created with the Asia-Pacific location hint, which Cloudflare treats as a preference.
- Deployment is by command after tests pass. Migrations run first and stay compatible with the version already live.
- Limits checked on 25 December 2026: [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/limits/), [fixed files](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/). Cloudflare can change its free plan. If it does, export gives you everything, and the code outside `worker/`, `server/` and `infrastructure/` does not depend on Cloudflare.

## 7. Quality

- **Phone feel:** respects safe areas, no page bounce or text selection on controls, 16 px or larger inputs so iPhone does not zoom, the add sheet stays above the keyboard.
- **Accessibility:** WCAG 2.2 AA. Every gesture has a button or key. Works at 200% text. Reduced motion removes movement.
- **Speed:** home interactive within 2 seconds on a mid-range phone on 4G; drags hold 60 frames a second; first load under 300 KB of compressed script. A returning user sees figures within a second of the fingerprint being accepted.
- **Tests:** unit tests for every module's `domain`, including month ends, leap years, late and early income, going under the cushion, balance checks with bills that did not go out, backdated entries, card bills either side of payday giving the same answer, statement and due days across month ends, every use of the four kinds listed in section 5, a transfer between each pair of behaviours and people, the same money split over two banks and the same debt over two cards giving one answer, two cards with different bill days, a card bill paid in two parts, a bill paid outside the app and found by a check, a card paid from an account that does not count, salary due today and confirmed after a check, both choices of "Card bills are paid from", a transfer between counted accounts and a card payment leaving safe to spend unchanged, an account switched off, one account short while another covers it, a bill paid today leaving "left today" unchanged, categories, smaller categories, and accounts with their refunds and write-offs, each adding up to the month's total, a late or early salary staying in its month, a payday on each day of the month, a write-off and an overpaid loan, a missed withdrawal found at a bank check, deleting an entry that settled a bill, refunds to the card, loans that never clear, a new loan that is not income, keypad sums, closing an account that is not at zero or still in use, a used type refusing a new behaviour, hiding against deleting, and the same file brought in twice. A property test applies random entries, then edits, deletes and undoes them, and checks that every account still equals its last check plus its entries. If the typed line is built, its rules are tested against the fixed list of lines, which grows with each mistake found. Contract tests run every port against both the in-memory version and a real local D1. Access tests cover each route locked and signed out; a challenge reused, expired, or issued for another purpose or device; no database write from a request without a signed-in device; a response from the wrong address; five wrong MPINs including parallel guesses; a reused recovery code; and the set-up code after set-up. Undo conflicts and repeat runs of the daily job are tested against D1. A build check confirms no page file contains data and the API is the only code that runs per request. Playwright covers the main flows at phone and desktop sizes, using Chrome's virtual passkey device. Manual checks on a real iPhone or Android phone cover fingerprint, gestures, keyboard, install and push.

## 8. Build order

Each step ends with something usable. [docs/plan](../../plan/README.md) splits these eight steps into milestones that are built, reviewed and merged one at a time.

| Step | Delivers | The owner does | Done when |
|---|---|---|---|
| 0. Prove it on the free plan | A throwaway app on a test address: a static page, one database read, passkey sign-in, MPIN unlock, one notification, the half-hourly job | Signs in to Cloudflare, opens it on a phone, tries a fingerprint | Everything works on that phone, and each request stays under 5 ms on Cloudflare. Otherwise this document changes. |
| 1. Foundation | Folder structure and import rules, design tokens in shadcn, shared components, navigation, sign-in, lock, recovery | Confirms the permanent address, saves the recovery codes | Sign in, lock and unlock work on the owner's phone. The access tests pass. |
| 2. Money rules | Everything in the money, timeline and entry `domain` folders: the four kinds, the four behaviours, safe to spend, card bills, loans, keypad sums | Nothing | Unit tests pass, including the worked example |
| 3. Daily money | First run, Home with the horizon, the money screen, Spending, Accounts with a page for each, All entries, the editors for accounts, types and categories, bills, subscriptions and salary, balance checks, editing, undo, themes, daily job, export, and the three cards the figures depend on: Income not confirmed, Card bill ready, Bill still waiting | Enters real figures and uses it for a week | A real week is tracked across all cards and accounts on a phone, and the tasks below were done without help |
| 4. The rest of Money | Income, Plan, budgets, goals, lent and borrowed, loans, the remaining money cards, the Look, Home and Money settings, and bringing in a CSV | Sets it up to taste and runs a full month | Every account matches its real balance at the end of the month |
| 5. Health | Weight, waist, sleep, BMI, own measures, reminders, weigh-in card | Logs a week | Entries and cards work end to end |
| 6. Ideas and documents | Both places and their cards | Adds documents | All four areas share the horizon |
| 7. Review and reach | Sunday review, notifications, offline entries, delete, and typing one line if the owner still wants it | Does one review | One review updates every area. An offline entry survives a restart. |

Add, first run and the menu show only what is built so far. Export comes in step 3, before real figures depend on a 7-day restore.

Every step costs ₹0. Each ends with a check of Cloudflare's usage page against the limits in section 6.

**Navigation check, in step 3.** The owner does these on a phone without being told how: add yesterday's lunch; see why safe to spend is what it is; add ₹250 of lunch paid in cash; add a new category while adding something; add a second credit card; record paying a card bill; find how much went on food this month; see how much was paid in cash; correct a wrong entry; add a subscription of ₹250; find the biggest bill before payday. In step 4: cancel a subscription, then undo it; change the colour of the sky. In step 6: find when the car insurance ends. Any that takes more than a few seconds of searching is changed before the next step.

After that, in the order of real need: bank statement files, health import. A native app would need Apple's paid developer account, so it stays out unless that changes.

## 9. Left to the builder

File names inside the folders, component APIs, exact query shapes, chart code, keyword lists, and icon drawings, as long as the behaviour above, the import rules in section 6 and the design system hold.

## 10. Open question

**Web address:** a name on the domain the owner has, or the free `workers.dev` one? Left until the milestone. Needed before the first real passkey is made. Nothing in the code depends on the answer, because the address is one value in the configuration.
