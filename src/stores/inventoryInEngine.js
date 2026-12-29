import { useInventoryStore } from './inventory'

/**
 * Throws unless the engine that is going to search holds the user's inventory. The engine itself is asked: without one
 * it searches the public catalogue, whatever the page says it is limited to (ABT #3850).
 */
export async function requireInventoryInEngine(mkf) {
    if (await mkf.library_context_empty()) {
        const reason = useInventoryStore().lastError ?? 'reload the page';
        throw new Error(`The advisers are set to use only your inventory, and it is not in the engine: ${reason}. Change the scope or the parts in My inventory.`);
    }
}
