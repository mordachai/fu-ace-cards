# Fabula Ultima Ace of Cards

Play the optional **Ace of Cards** class in Foundry VTT v14 with ProjectFU 5.0.1. Open a fanned hand on the canvas, play cards to a shared table, and resolve Magic Cards sets in chat. Decks, hands, and discard piles use Foundry’s native Cards documents.

<img src="https://raw.githubusercontent.com/mordachai/fu-ace-cards/v1.2.0/assets/docs/hand.png" alt="A hand showing all four suits, with the Five of Hearts and Five of Clubs selected to play" width="900">

## Install

In Foundry VTT, open **Add-on Modules → Install Module**, paste the release manifest, and select **Install**. Enable **Fabula Ultima: Ace of Cards** in your ProjectFU world. [Release manifest](https://github.com/mordachai/fu-ace-cards/releases/latest/download/module.json)

## Set up the table

1. Give each participating player **Owner** permission on a character with the **Ace of Cards** class or **Magic Cards** skill.
2. As the GM, open **Conflict desk → Setup**, or click **Set up Ace of Cards** in a fresh world. Choose the art for new decks. Expand a player’s row to choose their deck character if they own more than one eligible character, or to override skill levels and suit elements.
3. Save, then open the **Conflict desk** and click **Deal opening hands**. This deals five cards to each ready player. Select a player in the desk to inspect their hand or manage their deck individually.

<img src="https://raw.githubusercontent.com/mordachai/fu-ace-cards/v1.2.0/assets/docs/setup.png" alt="The Ace of Cards setup window with the Elemental and ProjectFU Symbols deck art options and a player ready to include" width="660">

Setup creates a private deck, hand, and discard pile for each linked character and a shared table in the Cards directory. The linked character supplies MP and skills. Auto skills read the character’s ProjectFU items and use Magic Cards SL 1, Mulligan SL 0, and Forbidden Rite off when the corresponding items are absent. To transfer control, update Actor ownership and rerun **Setup**. The active GM’s client processes card actions. Foundry distributes Cards records to clients, so someone inspecting the client can see card data that the interface hides.

## Play cards

1. Open **Your hand** at the bottom of the canvas. Select the cards you want to play and click **Play to table**.
2. On the **Shared table**, select your played cards. Choose **Return to hand** to take them back, or click **Resolve** for the set you want to play. The line below the table shows any requirements that block the action, and the MP counter highlights when you’re short.
3. In chat, choose a damage type or statuses if the set calls for them, then click **Pay MP**. Payment spends the MP and discards the played cards.
4. For an automated effect, target or select the relevant tokens, then click the apply action on the paid chat card. You can pick targets after paying. The player who played the set or the active GM can apply the effect. The module draws replacements when the effect is complete.

<img src="https://raw.githubusercontent.com/mordachai/fu-ace-cards/v1.2.0/assets/docs/table.png" alt="Four selected cards on the shared table, with Return to hand and Resolve Double Trouble controls" width="900">

### Assign a Joker

Click the pencil on a Joker in your hand or on the table. Pick a suit and rank, then click **Confirm**. Each suit tile shows its mapped element. Hover for two seconds to see both names. The selected card’s artwork appears over the Joker in the preview and stays on the Joker after confirmation. Click **Reset** and **Confirm** to clear its assignment.

<img src="https://raw.githubusercontent.com/mordachai/fu-ace-cards/v1.2.0/assets/docs/joker.png" alt="Assign Joker dialog with suit and element icons, rank tiles, Reset, and a ghosted Five of Hearts over the Joker" width="765">

### Resolve in chat

**Double Trouble** illustrates both stages. The first card lets you choose the damage type and pay 20 MP. The paid card lets you apply the chosen damage to the tokens you target or select when you click **Apply Damage**.

| Choose a damage type and pay | Apply the effect after payment |
| --- | --- |
| <img src="https://raw.githubusercontent.com/mordachai/fu-ace-cards/v1.2.0/assets/docs/chat-payment.png" alt="Double Trouble chat card with Ice selected and a Pay 20 MP button" width="400"> | <img src="https://raw.githubusercontent.com/mordachai/fu-ace-cards/v1.2.0/assets/docs/chat-effect.png" alt="Paid Double Trouble chat card showing 16 Ice damage and an Apply Damage button" width="400"> |

Handle **Magic Pair**’s weapon attack, **Jackpot**’s narrative recovery, and optional **Forbidden Rite** recycling at the table. The active GM can mark a manually handled effect complete in chat and draw replacements. Use **Mulligan** after hitting one or more enemies with an attack on your turn to discard and replace up to your skill level plus one cards. The group adjudicates the trigger.

### Choose a Sets menu mode

The GM can set the world’s **Sets menu** mode under **Configure Settings → Ace of Cards**.

- **Rules reference** is the default. It shows illustrated examples, requirements, MP costs, and effects. Players choose their own cards.
- **Assisted play** groups the combinations currently available in your hand and on the shared table. Click a combination to select its cards in place.

Use the Ace of Cards icon in Foundry’s token controls to hide or restore the canvas controls.

## Rules and migration

The module follows the revised 2026 rules. **Triple Support** restores HP only, and the highest rank determines **Blinding Flush**’s damage type. Other class and heroic skills, including **High or Low**, **Trap Card**, and **Card Vanguard**, are adjudicated at the table. [Fabula Ultima Bonus Collection](https://app.demiplane.com/nexus/fabulaultima/sources/bonus-collection) · [Magic Cards](https://fabulaultima.online/compendium/skills/magic-cards) · [Triple Support](https://app.demiplane.com/nexus/fabulaultima/unique-features/triple-support) · [Blinding Flush](https://app.demiplane.com/nexus/fabulaultima/unique-features/blinding-flush) · [Forbidden Rite](https://app.demiplane.com/nexus/fabulaultima/skills/forbidden-rite)

When upgrading from v13, run **Setup** to link existing decks to their characters and create missing stacks. Each player controls one character deck at a time. Switching characters stores the previous character’s stacks for later. The current approval controls appear on new resolution messages, and older chat messages remain readable. If a new operation enters **GM review**, check the step listed in chat and reconcile it before closing. Closing clears the pending operation without replaying its changes.

The screenshots show the module interface with example data. Fabula Ultima was created by Emanuele Galletto and is published by Need Games. This module is licensed under the [MIT License](LICENSE).
