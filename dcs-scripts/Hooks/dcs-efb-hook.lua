-- Install under Saved Games/DCS/Scripts/Hooks.
local ok, transport = pcall(function()
    return dofile(require("lfs").writedir() .. "Scripts/DCS-EFB/transport.lua")
end)
if not ok then return end

local call = transport.call
local link
local missionRunning = false
local callbacks = {}

local function publish()
    if not link then link = call(transport.open, net.lua2json) end
    if not link then return end
    local current = call(DCS.getCurrentMission) or {}
    local mission = current.mission or current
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

function callbacks.onMissionLoadEnd()
    call(publish)
end

function callbacks.onSimulationStart()
    missionRunning = true
    call(publish)
end

function callbacks.onSimulationStop()
    missionRunning = false
    call(publish)
    if link then call(link.close) end
    link = nil
end

function callbacks.onPlayerChangeSlot(id)
    if id == call(net.get_my_player_id) then call(publish) end
end

-- Phase 2 can register onRadioMessage(message, duration) and
-- onTriggerMessage(message, duration, clearView) here when a matching server
-- extension and packet schema exist. Keep them disabled by default.
call(DCS.setUserCallbacks, callbacks)
