-- Install under Saved Games/DCS/Scripts/DCS-EFB and load from Export.lua.
if DCS_EFB_EXPORT_LOADED then return end
local transport = dofile(require("lfs").writedir() .. "Scripts/DCS-EFB/transport.lua")
local call = transport.call
local previousStart = LuaExportStart
local previousFrame = LuaExportAfterNextFrame
local previousStop = LuaExportStop
local link, nextTelemetry, nextSlow, nextRestricted
local telemetryPeriod = 1 / 15

local function finite(value)
    return type(value) == "number" and value == value and math.abs(value) < math.huge
end

local function num(value)
    return finite(value) and value or 0
end

local function telemetry(self, lla, timestamp)
    local agl = call(LoGetAltitudeAboveGroundLevel)
    local tas = call(LoGetTrueAirSpeed)
    if not finite(agl) or not finite(tas) or not finite(lla.Lat) or not finite(lla.Long) then return end
    local heading = math.deg(num(self.Heading)) % 360
    local magnetic = call(LoGetMagneticYaw)
    link.send({
        kind = "telemetry", timestamp = timestamp, aircraftType = self.Name or "",
        lat = lla.Lat, lon = lla.Long,
        altMslMeters = call(LoGetAltitudeAboveSeaLevel) or num(lla.Alt), altAglMeters = agl,
        headingTrueDeg = heading, headingMagDeg = finite(magnetic) and math.deg(magnetic) % 360 or heading,
        pitchDeg = math.deg(num(self.Pitch)), bankDeg = math.deg(num(self.Bank)),
        iasMetersPerSec = num(call(LoGetIndicatedAirSpeed)), tasMetersPerSec = tas, mach = num(call(LoGetMachNumber))
    })
end

local function stores(timestamp)
    local payload = call(LoGetPayloadInfo) or {}
    local engine = call(LoGetEngineInfo) or {}
    local snares = call(LoGetSnares) or {}
    local fuelFlow = engine.FuelConsumption or {}
    local stations = transport.array()
    for key, station in pairs(payload.Stations or {}) do
        local index = tonumber(station.stationIndex or station.station or key)
        local weapon = station.weapon or {}
        if index and index > 0 then
            local name = station.weaponName or call(LoGetNameByType, weapon.level1, weapon.level2, weapon.level3, weapon.level4)
            stations[#stations + 1] = {
                stationIndex = index, clsid = station.CLSID or station.clsid,
                weaponName = type(name) == "string" and name or nil, count = math.max(0, num(station.count))
            }
        end
    end
    table.sort(stations, function(a, b) return a.stationIndex < b.stationIndex end)
    link.send({
        kind = "stores", timestamp = timestamp, stations = stations,
        currentStation = num(payload.CurrentStation), cannonShells = num((payload.Cannon or {}).shells),
        fuelInternalKg = num(engine.fuel_internal), fuelExternalKg = num(engine.fuel_external),
        fuelFlowKgPerSec = num(fuelFlow.left) + num(fuelFlow.right), chaff = num(snares.chaff), flare = num(snares.flare)
    })
end

local function route()
    local data = call(LoGetRoute) or {}
    local active = (data.goto_point or {}).this_point_num
    local convert = LoLoCoordinatesToGeoCoordinates or LoCoordinatesToGeoCoordinates
    local waypoints = transport.array()
    for key, waypoint in pairs(data.route or {}) do
        local position = waypoint.world_point
        local index = tonumber(waypoint.this_point_num or key)
        if position and index and finite(position.x) and finite(position.z) then
            local lat, lon = transport.position(convert, position.x, position.z)
            if lat and lon then
                waypoints[#waypoints + 1] = {
                    index = index, name = waypoint.name or ("STPT " .. index), lat = lat, lon = lon,
                    altMeters = num(position.y), isActive = waypoint.this_point_num == active and active ~= nil
                }
            end
        end
    end
    table.sort(waypoints, function(a, b) return a.index < b.index end)
    link.send({ kind = "route", waypoints = waypoints })
end

local function start()
    if link then link.close() end
    link = transport.open()
    nextTelemetry, nextSlow, nextRestricted = 0, 0, 0
end

local function frame()
    if not link then return end
    local now = link.now()
    if now < nextTelemetry then return end
    nextTelemetry = math.max(now - telemetryPeriod / 2, nextTelemetry) + telemetryPeriod
    local allowed = call(LoIsOwnshipExportAllowed)
    local self = allowed ~= false and call(LoGetSelfData)
    if type(self) ~= "table" then
        if now >= nextRestricted then
            nextRestricted = now + 2
            link.send({ kind = "status", ownshipAllowed = false, missionRunning = true })
        end
        return
    end
    local lla = self.LatLongAlt
    if type(lla) ~= "table" then return end
    nextRestricted = 0
    local timestamp = math.floor(now * 1000)
    call(telemetry, self, lla, timestamp)
    if now >= nextSlow then
        nextSlow = now + 1
        call(stores, timestamp)
        call(route)
    end
end

local function stop()
    if not link then return end
    call(link.send, { kind = "status", missionRunning = false })
    call(link.close)
    link = nil
end

LuaExportStart = function(...)
    call(previousStart, ...)
    call(start)
end
LuaExportAfterNextFrame = function(...)
    call(previousFrame, ...)
    call(frame)
end
LuaExportStop = function(...)
    call(stop)
    call(previousStop, ...)
end
DCS_EFB_EXPORT_LOADED = true
