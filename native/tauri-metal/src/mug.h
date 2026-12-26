#pragma once
#include <cstdio>
#include <filament/Camera.h>
#include <filament/Engine.h>
#include <filament/IndirectLight.h>
#include <filament/LightManager.h>
#include <filament/MaterialInstance.h>
#include <filament/Renderer.h>
#include <filament/Scene.h>
#include <filament/View.h>
#include <filament/Viewport.h>
#include <gltfio/AssetLoader.h>
#include <gltfio/FilamentAsset.h>
#include <gltfio/FilamentInstance.h>
#include <gltfio/MaterialProvider.h>
#include <gltfio/ResourceLoader.h>
#include <gltfio/materials/uberarchive.h>
#include <utils/EntityManager.h>
#include <cmath>

using namespace filament;
using namespace filament::gltfio;

// One instance per window, owned and used on the UI thread.
class Mug {
    Engine *engine = nullptr;
    Renderer *renderer = nullptr;
    SwapChain *chain = nullptr;
    Scene *scene = nullptr;
    View *view = nullptr;
    Camera *camera = nullptr;
    MaterialProvider *materials = nullptr;
    AssetLoader *loader = nullptr;
    FilamentAsset *mug = nullptr;
    IndirectLight *ambient = nullptr;
    utils::Entity eye, sun;

public:
    Mug() = default;
    Mug(const Mug&) = delete;
    Mug& operator=(const Mug&) = delete;

    bool prepare(Engine::Backend backend, void *nativeSurface, const uint8_t *bytes, size_t length) {
        engine = Engine::create(backend);
        if (!engine) return false;
        chain = engine->createSwapChain(nativeSurface);
        renderer = engine->createRenderer();
        Renderer::ClearOptions clear;
        clear.clearColor = {0.81f,0.81f,0.79f,1};
        clear.clear = true;
        renderer->setClearOptions(clear);
        scene = engine->createScene();
        view = engine->createView();
        view->setScene(scene);
        eye = utils::EntityManager::get().create();
        camera = engine->createCamera(eye);
        view->setCamera(camera);
        sun = utils::EntityManager::get().create();
        LightManager::Builder(LightManager::Type::DIRECTIONAL)
            .direction({0.65f,-0.85f,-0.55f}).intensity(100000).build(*engine,sun);
        scene->addEntity(sun);
        math::float3 sky{0.7f,0.73f,0.78f};
        ambient = IndirectLight::Builder().irradiance(1,&sky).intensity(31000).build(*engine);
        scene->setIndirectLight(ambient);
        materials = createUbershaderProvider(engine,UBERARCHIVE_DEFAULT_DATA,UBERARCHIVE_DEFAULT_SIZE);
        loader = AssetLoader::create({engine,materials});
        mug = loader->createAsset(bytes, uint32_t(length));
        if (!mug || !ResourceLoader({engine,nullptr,false}).loadResources(mug)) return false;
        mug->releaseSourceData();
        scene->addEntities(mug->getEntities(),mug->getEntityCount());
        fprintf(stderr,"%zu GLB entities\n",mug->getEntityCount());
        return true;
    }

    bool present(uint32_t w, uint32_t h, double scale, double yaw, uint32_t tint) {
        view->setViewport({0,0,w,h});
        // Keep space for the web controls at minimum window height.
        const double fov = 28.0 + fmax(0., 640. - h/scale) * .022;
        camera->setProjection(fov,double(w)/h,0.01,5);
        camera->lookAt({.33*sin(yaw),.15,.33*cos(yaw)}, {0,.046,0}, {0,1,0});
        auto *instance = mug->getInstance();
        math::float4 color{float(tint>>16 & 255)/255, float(tint>>8 & 255)/255,float(tint & 255)/255,1};
        for (size_t i=0; i<instance->getMaterialInstanceCount(); i++) {
            instance->getMaterialInstances()[i]->setParameter("baseColorFactor",RgbaType::sRGB,color);
        }
        if (!renderer->beginFrame(chain)) return false;
        renderer->render(view);
        renderer->endFrame();
        fprintf(stderr,"frame %ux%u @%.1f yaw %.3f color #%06x\n",w,h,scale,yaw,tint);
        return true;
    }

    ~Mug() {
        if (!engine) return;
        engine->destroy(view);
        engine->destroy(scene);
        if (mug) loader->destroyAsset(mug);
        AssetLoader::destroy(&loader);
        materials->destroyMaterials();
        delete materials;
        engine->destroy(ambient);
        for (auto id : {sun,eye}) {
            engine->destroy(id);
            utils::EntityManager::get().destroy(id);
        }
        engine->destroy(renderer);
        engine->destroy(chain);
        Engine::destroy(&engine);
        fprintf(stderr,"Filament released\n");
    }
};
