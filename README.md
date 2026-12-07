# Fabula Ultima Ace of Cards

A Foundry VTT v14 module for the optional Ace of Cards class. It uses native Foundry card stacks for hands, discards, and shared play, and adds a panel for choosing and resolving sets.

## Installation

In Foundry VTT, open **Add-on Modules → Install Module** and paste the [release manifest](https://github.com/mordachai/fu-ace-cards/releases/latest/download/module.json).

## Setup

1. Enable the module in a ProjectFU world. Automatic effects are available with ProjectFU 5.0.1.
2. Import a deck from **Ace of Card Decks** for each participating player. Create a hand and discard pile for each player, plus one shared pile for the table. Use separate stacks for each assignment.
3. Open **Ace of Cards** from the token controls. In **Setup**, select the table and each player's deck, hand, and discard pile. Enter their Magic Cards and Mulligan skill levels and select Forbidden Rite if applicable. Give each participating player ownership of their assigned character.
4. Select the permission checkbox to configure the stacks for this workflow. The table is visible in the normal Foundry interface. Assigned users can view their own hand and discard through the UI. The active GM executes card actions. Foundry distributes Cards records to clients, so module and sidebar visibility do not conceal card data from someone inspecting the client.
5. Choose the player in the panel and select **Start conflict** to shuffle and draw five cards. **Recall deck** resets the player's stacks without drawing.

## Play

Select cards in your hand to resolve a set directly or stage them on the table. Select your table cards to take them back or resolve them. Use the pencil on a Joker to assign a rank and suit. The panel suggests affordable sets. To resolve a set that affects other characters, target the appropriate visible tokens before confirming.

Magic Cards spends MP and discards the selected cards before the effect. The GM reviews the effect and targets in chat, then either applies the effect and draws replacements or confirms that the table handled the effect manually. Magic Pair's weapon attack requires manual resolution. A GM also handles Jackpot's narrative recovery and any optional Forbidden Rite recycling. After hitting one or more enemies with an attack on your turn, use Mulligan to discard and replace up to your skill level plus one cards. The group adjudicates the trigger.

The revised 2026 rules govern the core workflow, including Triple Support restoring HP only and Blinding Flush using the highest rank for its damage type. Other class and heroic skill effects such as High or Low, Trap Card, and Card Vanguard require adjudication at the table. [Fabula Ultima Bonus Collection](https://app.demiplane.com/nexus/fabulaultima/sources/bonus-collection) · [Magic Cards](https://fabulaultima.online/compendium/skills/magic-cards) · [Triple Support](https://app.demiplane.com/nexus/fabulaultima/unique-features/triple-support) · [Blinding Flush](https://app.demiplane.com/nexus/fabulaultima/unique-features/blinding-flush) · [Forbidden Rite](https://app.demiplane.com/nexus/fabulaultima/skills/forbidden-rite)

## Upgrading from v13

Open **Setup** and review the imported deck assignments before saving. Choose the shared table explicitly if several piles are named Table. Setup does not move cards when saving assignments. Historical chat messages remain readable, but the rewrite recognizes approval controls only on new resolution messages. If a new operation enters GM review, check the cards, MP, and affected targets before closing it. Closing it clears the pending operation without replaying writes.

## Development

Run `npm ci` with Node.js 24 to install development tools. Use `npm run lint`, `npm run check`, and `npm test` to check the code and rules fixtures. In Foundry, use a GM and separate player accounts to verify hand ownership, table synchronization, and chat resolution.

## Releases

A version bump in `module.json` pushed to `main` runs the checks and creates a tagged GitHub release with `module.json` and `module.zip`. GitHub Releases hosts both installer assets. Manage any Foundry package listing updates separately.

Fabula Ultima was created by Emanuele Galletto and is published by Need Games. This module is licensed under the [MIT License](LICENSE).
