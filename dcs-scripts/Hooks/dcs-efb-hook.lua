-- Install under Saved Games/DCS/Scripts/Hooks.
local ok, transport = pcall(function()
    return dofile(require("lfs").writedir() .. "Scripts/DCS-EFB/transport.lua")
end)
if not ok then return end

local call = transport.call
local link
local missionRunning = false
local callbacks = {}
local forcedView, nextWorldObjects, worldSequence = nil, 0, 0
local worldBatchSize = 64

local function finite(value)
    return type(value) == "number" and value == value and math.abs(value) < math.huge
end

local function f10Scope(view)
    if view == "optview_all" then return "all" end
    if view == "optview_onlyallies" then return "allies" end
    if view ~= nil then return "visibility_restricted" end
end

local function objectScope(export)
    local allowed = call(export.LoIsObjectExportAllowed)
    if allowed == false then return "export_disabled" end
    if allowed ~= true then return "visibility_unknown" end

    local options = call(DCS.getMissionOptions)
    local difficulty = type(options) == "table" and options.difficulty
    local missionScope = f10Scope(forcedView)
    local activeScope = f10Scope(type(difficulty) == "table" and difficulty.optionsView or nil)
    -- Briefing options and enforced mission options can both constrain the map.
    if missionScope == "visibility_restricted" or activeScope == "visibility_restricted" then
        return "visibility_restricted"
    end
    if missionScope == "allies" or activeScope == "allies" then return "allies" end
    if missionScope == "all" or activeScope == "all" or call(DCS.isMultiplayer) == false then return "all" end
    return "visibility_unknown"
end

local function sendWorldObjects(scope, coalition, objects)
    if not link then return end
    worldSequence = math.max(worldSequence + 1, math.floor(link.now() * 1000))
    local parts = math.max(1, math.ceil(#objects / worldBatchSize))
    for part = 1, parts do
        local batch = transport.array()
        local offset = (part - 1) * worldBatchSize
        for index = offset + 1, math.min(offset + worldBatchSize, #objects) do
            batch[#batch + 1] = objects[index]
        end
        link.send({ kind = "world_objects", sequence = worldSequence, scope = scope,
            coalition = coalition, part = part, parts = parts, objects = batch })
    end
end

local function updateWorldObjects()
    if not missionRunning or not link then return end
    local now = link.now()
    if now < nextWorldObjects then return end
    nextWorldObjects = now + 1

    local export = Export or {}
    local scope, side = objectScope(export), nil
    if scope == "allies" then
        local player = call(net.get_my_player_id)
        side = player and call(net.get_player_info, player, "side")
        if side ~= 1 and side ~= 2 and call(export.LoIsOwnshipExportAllowed) ~= false then
            local ownship = call(export.LoGetSelfData)
            side = type(ownship) == "table" and ownship.CoalitionID
        end
        if side ~= 1 and side ~= 2 then scope, side = "visibility_unknown", nil end
    end
    if scope ~= "all" and scope ~= "allies" then return sendWorldObjects(scope, nil, {}) end

    local units = call(export.LoGetWorldObjects, "units")
    if type(units) ~= "table" then return sendWorldObjects("unavailable", nil, {}) end
    local objects = {}
    for id, unit in pairs(units) do
        if type(unit) == "table" and (type(id) == "number" or type(id) == "string") then
            local coalition = unit.CoalitionID
            local lla = unit.LatLongAlt
            local key = tostring(id)
            if (scope == "all" or coalition == side) and #key > 0 and #key <= 40 and type(lla) == "table"
                and finite(lla.Lat) and math.abs(lla.Lat) <= 90 and finite(lla.Long) and math.abs(lla.Long) <= 180 then
                local name = unit.UnitName or unit.Name
                if type(name) ~= "string" or #name == 0 or #name > 256 then name = key end
                objects[#objects + 1] = { id = key, name = name, lat = lla.Lat, lon = lla.Long,
                    coalition = (coalition == 0 or coalition == 1 or coalition == 2) and coalition or nil,
                    altMeters = finite(lla.Alt) and lla.Alt or nil,
                    headingTrueDeg = finite(unit.Heading) and math.deg(unit.Heading % (2 * math.pi)) % 360 or nil }
            end
        end
    end
    sendWorldObjects(scope, side, objects)
end

local function publish()
    if not link then link = call(transport.open) end
    if not link then return end
    local current = call(DCS.getCurrentMission) or {}
    local mission = current.mission or current
    local forced = mission.forcedOptions
    forcedView = type(forced) == "table" and forced.optionsView or nil
    local player = call(net.get_my_player_id)
    local slot = player and call(net.get_player_info, player, "slot")
    local side = player and call(net.get_player_info, player, "side")
    local aircraft = slot and call(DCS.getUnitType, slot)
    local ownship = Export or {}
    local allowed = call(ownship.LoIsOwnshipExportAllowed)
    if allowed ~= false and missionRunning and (not aircraft or not side or side == 0) then
        local self = call(ownship.LoGetSelfData)
        if type(self) == "table" then
            aircraft = aircraft or self.Name
            if not side or side == 0 then side = self.CoalitionID end
        end
    end
    local coalition = side == 1 and "red" or side == 2 and "blue" or nil
    local ownCoalition = coalition and mission.coalition and mission.coalition[coalition]
    local bullseye = ownCoalition and ownCoalition.bullseye
    local point
    if bullseye then
        local convert = ownship.LoLoCoordinatesToGeoCoordinates or ownship.LoCoordinatesToGeoCoordinates
        local lat, lon = transport.position(convert, bullseye.x, bullseye.y)
        if lat and lon then point = { lat = lat, lon = lon } end
    end
    local packet = { kind = "status", missionRunning = missionRunning,
        theater = mission.theatre or mission.theater, aircraftType = aircraft, bullseye = point }
    -- The export callback supplies positive permission once actual ownship data is available.
    if allowed == false and missionRunning then packet.ownshipAllowed = false end
    link.send(packet)
end

function callbacks.onMissionLoadBegin()
    missionRunning = false
    sendWorldObjects("inactive", nil, {})
end

function callbacks.onMissionLoadEnd()
    call(publish)
end

function callbacks.onSimulationStart()
    missionRunning = true
    nextWorldObjects = 0
    call(publish)
end

function callbacks.onSimulationFrame()
    call(updateWorldObjects)
end

function callbacks.onSimulationStop()
    missionRunning = false
    sendWorldObjects("inactive", nil, {})
    call(publish)
    if link then call(link.close) end
    link = nil
end

function callbacks.onNetDisconnect()
    missionRunning = false
    sendWorldObjects("inactive", nil, {})
end

function callbacks.onPlayerChangeSlot(id)
    if id == call(net.get_my_player_id) then
        sendWorldObjects("inactive", nil, {})
        nextWorldObjects = 0
        call(publish)
    end
end

-- Phase 2 can register onRadioMessage(message, duration) and
-- onTriggerMessage(message, duration, clearView) here when a matching server
-- extension and packet schema exist. Keep them disabled by default.
call(DCS.setUserCallbacks, callbacks)
