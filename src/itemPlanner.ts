import type { Doc } from '../convex/_generated/dataModel'

type Item = Doc<'items'>
export type Component = { id: string; name: string; iconPath?: string }
export type Recipe = { item: Item; parts: readonly [Component, Component] }
export type Inventory = ReadonlyMap<string, number>

function componentId(name: string) {
    return name.trim().toLowerCase()
}

export function buildItemCatalog(items: ReadonlyArray<Item>) {
    const components = new Map<string, Component>()
    const aliases = new Map<string, Component>()
    for (const item of items) {
        if (!item.isComponent || !item.name) continue
        // Legacy sets can list the same component under both the old and new IDs.
        const id = componentId(item.name)
        let component = components.get(id)
        if (!component) {
            component = { id, name: item.name, iconPath: item.iconPath }
            components.set(id, component)
        }
        component.iconPath ??= item.iconPath
        if (item.key) aliases.set(item.key, component)
        if (item.nameId) aliases.set(item.nameId, component)
    }

    const recipes: Array<Recipe> = []
    const seen = new Set<string>()
    for (const item of items) {
        if (item.isComponent || !item.name || item.composition?.length !== 2) continue
        const first = aliases.get(item.composition[0])
        const second = aliases.get(item.composition[1])
        if (!first || !second) continue
        const key = JSON.stringify([componentId(item.name), ...[first.id, second.id].sort()])
        if (seen.has(key)) continue
        seen.add(key)
        recipes.push({ item, parts: [first, second] })
    }
    return {
        components: [...components.values()].sort((a, b) => a.name.localeCompare(b.name)),
        recipes: recipes.sort((a, b) => (a.item.name ?? '').localeCompare(b.item.name ?? '')),
    }
}

export function missingParts(recipe: Recipe, inventory: Inventory) {
    const [first, second] = recipe.parts
    const missing: Array<Component> = []
    if ((inventory.get(first.id) ?? 0) === 0) missing.push(first)
    const secondNeeded = first.id === second.id ? 2 : 1
    if ((inventory.get(second.id) ?? 0) < secondNeeded) missing.push(second)
    return missing
}

export function changeComponent(inventory: Inventory, id: string, delta: number) {
    const count = (inventory.get(id) ?? 0) + delta
    if (count < 0) return inventory
    const next = new Map(inventory)
    if (count === 0) next.delete(id)
    else next.set(id, count)
    return next
}

export type ItemPlan = { inventory: Inventory; crafted: ReadonlyArray<Recipe> }

export function craftItem(plan: ItemPlan, recipe: Recipe): ItemPlan {
    if (missingParts(recipe, plan.inventory).length) return plan
    return {
        inventory: recipe.parts.reduce<Inventory>((inventory, part) => changeComponent(inventory, part.id, -1), plan.inventory),
        crafted: [...plan.crafted, recipe],
    }
}

export function undoCraft(plan: ItemPlan): ItemPlan {
    const last = plan.crafted.at(-1)
    if (!last) return plan
    return {
        inventory: last.parts.reduce<Inventory>((inventory, part) => changeComponent(inventory, part.id, 1), plan.inventory),
        crafted: plan.crafted.slice(0, -1),
    }
}
