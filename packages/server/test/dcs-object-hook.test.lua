-- Run from the repository root with Lua 5.1 or DCS's bin/luae.exe.
local now, sent, wire = 100, {}, {}
package.preload.lfs = function() return { writedir = function() return "" end } end
package.preload.socket = function()
    return {
        gettime = function() return now end,
        udp = function()
            return {
                settimeout = function() end,
                close = function() end,
                sendto = function(_, bytes, address, port)
                    assert(address == "127.0.0.1" and port == 42069)
                    wire[#wire + 1] = bytes
                end
            }
        end
    }
end

local load = dofile
local transport = load("dcs-scripts/DCS-EFB/transport.lua")
local open = transport.open
transport.open = function()
    local link = open()
    local send = link.send
    link.send = function(packet)
        if packet.kind == "world_objects" then sent[#sent + 1] = packet end
        send(packet)
    end
    return link
end
dofile = function(path)
    if path == "Scripts/DCS-EFB/transport.lua" then return transport end
    return load(path)
end

local callbacks, view, forcedView
local side, permitted, worldReads = 2, true, 0
local units = {
    { UnitName = "Blue", CoalitionID = 2, LatLongAlt = { Lat = 42, Long = 42 } },
    { UnitName = "Red", CoalitionID = 1, LatLongAlt = { Lat = 43, Long = 43 } },
    { UnitName = "Neutral", CoalitionID = 0, LatLongAlt = { Lat = 44, Long = 44 } }
}
for _ = 1, 64 do
    units[#units + 1] = { UnitName = "Ground unit", CoalitionID = 1, LatLongAlt = { Lat = 41, Long = 41 } }
end
DCS = {
    isMultiplayer = function() return true end,
    getCurrentMission = function() return { forcedOptions = { optionsView = forcedView } } end,
    getMissionOptions = function() return { difficulty = { optionsView = view } } end,
    setUserCallbacks = function(value) callbacks = value end
}
net = {
    get_my_player_id = function() return 1 end,
    get_player_info = function(_, key) if key == "side" then return side end end
}
Export = {
    LoIsObjectExportAllowed = function() return permitted end,
    LoIsOwnshipExportAllowed = function() return false end,
    LoGetWorldObjects = function(category)
        assert(category == "units")
        worldReads = worldReads + 1
        return units
    end
}

local function tick()
    now = now + 1
    callbacks.onSimulationFrame()
    return sent[#sent]
end

load("dcs-scripts/Hooks/dcs-efb-hook.lua")
callbacks.onSimulationStart()
view = "optview_all"
local all = tick()
assert(all.scope == "all" and all.parts == 2 and all.part == 2)
assert(#sent[1].objects == 64 and #all.objects == 3 and sent[1].sequence == all.sequence)
local sawNeutral = false
for _, packet in ipairs({ sent[1], all }) do
    for _, object in ipairs(packet.objects) do
        if object.name == "Neutral" and object.coalition == 0 then sawNeutral = true end
    end
end
assert(sawNeutral)

view = "optview_onlyallies"
local allies = tick()
assert(allies.scope == "allies" and allies.coalition == 2 and #allies.objects == 1)
assert(allies.objects[1].name == "Blue" and not wire[#wire]:find('"Red"', 1, true))

side = 1
callbacks.onPlayerChangeSlot(1)
assert(sent[#sent].scope == "inactive" and sent[#sent].sequence > allies.sequence)
local red = tick()
assert(red.scope == "allies" and red.coalition == 1 and red.parts == 2)
for _, packet in ipairs({ sent[#sent - 1], red }) do
    for _, object in ipairs(packet.objects) do assert(object.coalition == 1) end
end

local reads = worldReads
permitted = false
assert(tick().scope == "export_disabled" and worldReads == reads)
assert(wire[#wire]:find('"objects":[]', 1, true))
permitted = nil
assert(tick().scope == "visibility_unknown" and worldReads == reads)
permitted = true
view = "optview_allies"
assert(tick().scope == "visibility_restricted" and worldReads == reads)
view = "optview_extended"
assert(tick().scope == "visibility_restricted" and worldReads == reads)
view = nil
assert(tick().scope == "visibility_unknown" and worldReads == reads)

forcedView, view = "optview_onlyallies", "optview_all"
callbacks.onMissionLoadBegin()
assert(sent[#sent].scope == "inactive")
callbacks.onMissionLoadEnd()
callbacks.onSimulationStart()
assert(tick().scope == "allies")
callbacks.onNetDisconnect()
local disconnected = sent[#sent]
assert(disconnected.scope == "inactive" and tick() == disconnected)
callbacks.onSimulationStop()
assert(sent[#sent].scope == "inactive")
print("DCS object hook permission and lifecycle checks passed")
