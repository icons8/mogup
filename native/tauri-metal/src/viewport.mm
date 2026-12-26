#import <Cocoa/Cocoa.h>
#import <QuartzCore/CAMetalLayer.h>
#import <objc/runtime.h>
#include "mug.h"

@interface MGSurface : NSView {
    Mug mug;
}
@end

@implementation MGSurface
- (CALayer *)makeBackingLayer { return [CAMetalLayer layer]; }
- (NSView *)hitTest:(NSPoint)point { return nil; }

- (BOOL)prepare:(const uint8_t *)bytes size:(size_t)length {
    self.wantsLayer = YES;
    return mug.prepare(Engine::Backend::METAL, (__bridge void *)self.layer, bytes, length);
}

- (BOOL)present:(double)yaw color:(uint32_t)tint {
    CAMetalLayer *layer = (CAMetalLayer *)self.layer;
    const CGFloat scale = self.window.backingScaleFactor;
    const uint32_t w = lround(self.bounds.size.width * scale);
    const uint32_t h = lround(self.bounds.size.height * scale);
    if (!w || !h) return NO;
    layer.contentsScale = scale;
    layer.drawableSize = CGSizeMake(w,h);
    return mug.present(w, h, scale, yaw, tint);
}
@end

static char surfaceKey;
extern "C" bool render_mug(void *ptr, const uint8_t *bytes, size_t len, double yaw, uint32_t tint) {
    NSView *web = (__bridge NSView *)ptr;
    if (![NSThread isMainThread] || !web.window || !web.superview) return false;
    MGSurface *surface = objc_getAssociatedObject(web,&surfaceKey);
    if (!surface) {
        surface = [[MGSurface alloc] initWithFrame:web.frame];
        surface.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        [web.superview addSubview:surface positioned:NSWindowBelow relativeTo:web];
        if (![surface prepare:bytes size:len]) {
            [surface removeFromSuperview];
            return false;
        }
        objc_setAssociatedObject(web,&surfaceKey,surface,OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
    surface.frame = web.frame;
    return [surface present:yaw color:tint];
}

extern "C" void release_mug(void *ptr) {
    NSView *web = (__bridge NSView *)ptr;
    MGSurface *surface = objc_getAssociatedObject(web,&surfaceKey);
    [surface removeFromSuperview];
    objc_setAssociatedObject(web,&surfaceKey,nil,OBJC_ASSOCIATION_ASSIGN);
}
