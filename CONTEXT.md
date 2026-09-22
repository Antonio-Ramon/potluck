# Potluck

Um app onde qualquer pessoa cria a lista do seu chá de casa nova e a compartilha por link, e cada convidado se compromete a levar parte dos itens. "Potluck" é o nome do produto e do repositório, não um termo do domínio.

## Language

**List**:
One housewarming's set of Items, owned by exactly one Host and shared with Guests through its own link. Lists are independent of each other.
_Avoid_: registry, event, lista de presentes

**Share link**:
The secret, hard-to-guess address through which Guests reach a List. The Host can replace it, and the old one stops working.
_Avoid_: URL, invite, convite

**Closed**:
A List its Host has closed by hand: Guests still see it, but can make no Claims, Reductions or Cancellations. The Host can reopen it.
_Avoid_: archived, ended, finished, encerrada

**Item**:
Something the new home needs, belonging to exactly one List, with a Needed quantity, an optional description and an optional image.
_Avoid_: gift, product, presente

**Claim**:
A guest's commitment to bring a number of units of one Item.
_Avoid_: reservation, order, escolha, "garantido"

**Guest**:
The person making a Claim, known only by the name they type; not an account.
_Avoid_: user, convidado

**Host**:
A person signed in with Google who owns one or more Lists and maintains their Items and Claims.
_Avoid_: admin, owner, user, dono

**Reduction**:
Lowering a Guest's claimed quantity on an Item by one unit, from the same device that made the Claim. Reducing the last unit is a Cancellation.
_Avoid_: decrease, edit

**Cancellation**:
The removal of a Claim, either by its Guest from the same device that made it, or by the Host.
_Avoid_: undo, withdrawal, desfazer (only as the button label)

**Guest name**:
How a Guest is shown on an Item. Claims on the same Item under the same Guest name are shown as one, with their quantities summed. Two names are the same Guest name when they differ only in letter case, accents or extra spaces; the one typed first is displayed.
_Avoid_: author, nickname

**Needed**:
The total number of units of an Item the home needs.
_Avoid_: target, quantidade necessária

**Claimed**:
The sum of the quantities of all Claims on an Item. Never exceeds Needed.
_Avoid_: guaranteed, reserved

**Remaining**:
Needed minus Claimed.
_Avoid_: balance, saldo, falta

**Complete**:
An Item whose Remaining is zero; it accepts no more Claims.
_Avoid_: sold out, closed, esgotado
