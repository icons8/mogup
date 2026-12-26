#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include "mug.h"

static constexpr wchar_t key[] = L"mogup.filament.viewport";

extern "C" bool render_mug(void *ptr, const uint8_t *bytes, size_t len, double yaw, uint32_t tint) {
    HWND window = static_cast<HWND>(ptr);
    RECT rect;
    if (!GetClientRect(window, &rect) || !rect.right || !rect.bottom) return false;
    Mug *mug = static_cast<Mug *>(GetPropW(window, key));
    if (!mug) {
        mug = new Mug;
        if (!mug->prepare(Engine::Backend::VULKAN, window, bytes, len) ||
            !SetPropW(window, key, mug)) {
            delete mug;
            return false;
        }
    }
    return mug->present(rect.right, rect.bottom, GetDpiForWindow(window) / 96.0, yaw, tint);
}

extern "C" void release_mug(void *ptr) {
    delete static_cast<Mug *>(RemovePropW(static_cast<HWND>(ptr), key));
}
