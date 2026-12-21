import assert from 'node:assert/strict'
import test from 'node:test'
import { recapIconCandidates } from '../src/yearRecap/recapAssets.ts'

const cdn = 'https://raw.communitydragon.org'
const plugin = 'plugins/rcp-be-lol-game-data/global/default'
const pbe = `${cdn}/pbe/${plugin}`

test('a Set 17 portrait loads from the historical patch rather than depending on current PBE', () => {
    const urls = recapIconCandidates({
        id: 'tft17_rammus', setKey: 'TFTSet17', kind: 'unit',
        iconPath: '/lol-game-data/assets/ASSETS/Characters/TFT17_Rammus/HUD/TFT17_Rammus_Square.TFT_Set17.jpg',
    }, pbe)
    const path = 'assets/characters/tft17_rammus/hud/tft17_rammus_square.tft_set17.jpg'
    assert.equal(urls[0], `${cdn}/16.16/${plugin}/${path}`)
    assert.ok(urls.includes(`${pbe}/${path}`))
})

test('raw match IDs recover legacy item icons, but numeric IDs do not guess an image', () => {
    for (const id of ['tft_item_gargoylestoneplate', 'tft_item_warmogsarmor', 'tft_item_madredsbloodrazor']) {
        const [first] = recapIconCandidates({ id, setKey: 'TFTSet17', kind: 'item' }, pbe)
        assert.equal(first, `${cdn}/16.16/${plugin}/assets/maps/tft/icons/items/hexcore/${id}.png`)
    }
    assert.deepEqual(recapIconCandidates({ id: '17', setKey: 'TFTSet17', kind: 'item' }, pbe), [])
    assert.deepEqual(recapIconCandidates({ id: 'tft_item_unlisted', setKey: 'TFTSet17', kind: 'item' }, pbe), [])
    assert.deepEqual(recapIconCandidates({ id: 'unknown_trait', setKey: null, kind: 'trait' }, pbe), [])
})

test('a pinned Data Dragon URL keeps its original asset casing', () => {
    const iconPath = 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-item/DA_GargoyleStoneplate.png'
    const urls = recapIconCandidates({ id: 'da_gargoylestoneplate', setKey: 'TFTSet19', kind: 'item', iconPath }, pbe)
    assert.equal(urls[0], iconPath)
})
