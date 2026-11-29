local function socketModule()
    local ok, socket = pcall(require, "socket")
    if ok and type(socket) == "table" and socket.udp then return socket end

    local oldPath, oldCPath = package.path, package.cpath
    package.path = oldPath .. [[;.\LuaSocket\?.lua]]
    package.cpath = oldCPath .. [[;.\LuaSocket\?.dll]]
    ok, socket = pcall(require, "socket")
    package.path, package.cpath = oldPath, oldCPath
    if ok and type(socket) == "table" and socket.udp then return socket end

    -- DCS also ships the LuaSocket core as a DLL under bin or bin-mt.
    ok, socket = pcall(require, "socket.core")
    if ok and type(socket) == "table" and socket.udp then return socket end
    for _, dll in ipairs({ "./bin/lua-socket.dll", "./bin-mt/lua-socket.dll" }) do
        local open = package.loadlib(dll, "luaopen_socket_core")
        if open then
            ok, socket = pcall(open)
            if ok and type(socket) == "table" and socket.udp then return socket end
        end
    end
end

local escapes = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
local array = {}
local function encode(value)
    local kind = type(value)
    if kind == "string" then
        return '"' .. value:gsub('[%z\1-\31\\"]', function(char)
            return escapes[char] or string.format("\\u%04x", char:byte())
        end) .. '"'
    elseif kind == "number" then
        if value ~= value or math.abs(value) == math.huge then return "null" end
        return (string.format("%.16g", value):gsub(",", "."))
    elseif kind == "boolean" then
        return tostring(value)
    elseif kind == "table" then
        local fields = {}
        if getmetatable(value) == array then
            for _, item in ipairs(value) do fields[#fields + 1] = encode(item) end
            return "[" .. table.concat(fields, ",") .. "]"
        end
        for key, item in pairs(value) do fields[#fields + 1] = encode(key) .. ":" .. encode(item) end
        return "{" .. table.concat(fields, ",") .. "}"
    end
    return "null"
end

local function open(json)
    local socket = socketModule()
    if not socket then return nil end
    local udp = socket.udp()
    if not udp then return nil end
    udp:settimeout(0)
    return {
        now = socket.gettime or os.time,
        send = function(packet)
            local bytes = (json or encode)(packet)
            if type(bytes) == "string" and #bytes <= 65507 then
                udp:sendto(bytes, "127.0.0.1", 42069)
            end
        end,
        close = function() udp:close() end
    }
end

local function call(fn, ...)
    if type(fn) ~= "function" then return nil end
    local ok, a, b = pcall(fn, ...)
    if ok then return a, b end
end

local function position(convert, x, z)
    local a, b = call(convert, x, z)
    if type(a) == "table" then
        a, b = a.latitude or a.lat or a.Lat or a[1], a.longitude or a.lon or a.Long or a[2]
    end
    if type(a) == "number" and type(b) == "number" then return a, b end
end

return { open = open, call = call, position = position,
    array = function() return setmetatable({}, array) end }
