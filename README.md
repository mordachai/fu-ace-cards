# Fabula Ultima Ace of Cards

A Foundry VTT v14 module for the optional Ace of Cards class. It uses native Foundry card stacks for hands, discards, and shared play, and adds a panel for choosing and resolving sets.

## Installation

In Foundry VTT, open **Add-on Modules → Install Module** and paste the [release manifest](https://github.com/mordachai/fu-ace-cards/releases/latest/download/module.json).

## Setup

1. Enable the module in a ProjectFU world. Automatic effects are available with ProjectFU 5.0.1.
2. Give each card player Owner permission on a character with the **Ace of Cards** class or **Magic Cards** skill. Open **Setup** from the **Conflict desk**, or click **Set up Ace of Cards** on a fresh world. If a player owns several eligible characters, open their row to select the **Deck character**. Pick the deck art and uncheck any eligible players who are sitting out.
3. Setup links each private deck, hand, and discard pile to its character and groups them in the Cards directory under the controller’s and character’s names. The shared table sits at the root. The character provides the MP and skills regardless of the user’s selected Foundry character. To transfer control, update Actor ownership and rerun Setup. Open a player row to override skills or suit elements. Auto skills read matching ProjectFU items and use Magic Cards SL 1, Mulligan SL 0, and Forbidden Rite off when the items are absent.
4. Use **Deal opening hands** in the **Conflict desk** to deal five cards to players whose decks are ready. Select a player there to inspect their hand or draw, recall, and restart their individual deck.

Players can view their own hand and discard and the shared table through Foundry’s interface. The active GM executes card actions. Foundry distributes Cards records to clients, so module and sidebar visibility do not conceal card data from someone inspecting the client.

## Play

Click **Your hand** at the bottom of the canvas to open the fan. Select cards and click **Play to table**. On the shared table, select the cards to return them to your hand or resolve them. Use the pencil on a Joker to assign its rank and suit. **Resolve** posts the set to chat. Choose any required statuses or damage type, then click **Pay MP** to spend the MP and discard the cards. For automated effects, target or select the appropriate tokens and click the apply button on the paid chat card. The player or active GM can apply the effect and draw replacements. The active GM can confirm a manually handled effect. Check the line below the shared table for any requirements. The MP counter highlights when the selected table cards cost more than the character has. Use the Ace of Cards icon in the token controls to hide or restore the HUD.

The GM chooses the world’s **Sets menu** mode in **Configure Settings → Ace of Cards**. **Rules reference**, the default, shows illustrated examples, requirements, MP costs, and effects while players select their own cards. **Assisted play** shows matching combinations from the hand and shared table, grouped by set type, with card art and effect previews. Click a combination to select its cards where they are.

Magic Cards spends MP and discards the selected cards before the effect. When a set allows multiple damage types, the player who played it chooses one on the chat card. The GM reviews the effect and targets in chat, then either applies the effect and draws replacements or confirms that the table handled the effect manually. Magic Pair's weapon attack requires manual resolution. A GM also handles Jackpot's narrative recovery and any optional Forbidden Rite recycling. After hitting one or more enemies with an attack on your turn, use Mulligan to discard and replace up to your skill level plus one cards. The group adjudicates the trigger.

The revised 2026 rules govern the core workflow, including Triple Support restoring HP only and Blinding Flush using the highest rank for its damage type. Other class and heroic skill effects such as High or Low, Trap Card, and Card Vanguard require adjudication at the table. [Fabula Ultima Bonus Collection](https://app.demiplane.com/nexus/fabulaultima/sources/bonus-collection) · [Magic Cards](https://fabulaultima.online/compendium/skills/magic-cards) · [Triple Support](https://app.demiplane.com/nexus/fabulaultima/unique-features/triple-support) · [Blinding Flush](https://app.demiplane.com/nexus/fabulaultima/unique-features/blinding-flush) · [Forbidden Rite](https://app.demiplane.com/nexus/fabulaultima/skills/forbidden-rite)

## Upgrading from v13

Run **Setup** to link existing player decks to their characters and create missing stacks. Each player controls one character deck at a time. Switching characters stores the previous character’s stacks so they can be used again. The selected art applies when creating a deck. Historical chat messages remain readable, but the rewrite recognizes approval controls only on new resolution messages. If a new operation enters GM review, check the step listed in chat before closing it. Closing it clears the pending operation without replaying writes.

## Development

Run `npm ci` with Node.js 24 to install development tools. Use `npm run lint`, `npm run check`, and `npm test` to check the code and rules fixtures. In Foundry, use a GM and separate player accounts to verify hand ownership, table synchronization, and chat resolution.

## Releases

A version bump in `module.json` pushed to `main` runs the checks and creates a tagged GitHub release with `module.json` and `module.zip`. GitHub Releases hosts both installer assets. Manage any Foundry package listing updates separately.

Fabula Ultima was created by Emanuele Galletto and is published by Need Games. This module is licensed under the [MIT License](LICENSE).
