#include <filament/Engine.h>
#include <filament/Camera.h>
#include <filament/Material.h>
#include <filament/MaterialInstance.h>
#include <filament/RenderableManager.h>
#include <filament/Renderer.h>
#include <filament/View.h>
#include <filament/Viewport.h>
#include <filament/Scene.h>
#include <filament/SwapChain.h>
#include <filament/VertexBuffer.h>
#include <filament/IndexBuffer.h>
#include <filament/Texture.h>
#include <filament/TextureSampler.h>
#include <utils/EntityManager.h>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <vector>
using namespace filament;

int main() {
    auto e = Engine::create(Engine::Backend::METAL);
    assert(e && e->getBackend() == Engine::Backend::METAL);
    auto sc = e->createSwapChain(128,128,SwapChain::CONFIG_READABLE);
    auto r = e->createRenderer();
    Renderer::ClearOptions clear;
    clear.clear = true;
    clear.clearColor = {0,0,0,1};
    r->setClearOptions(clear);
    auto scene = e->createScene();
    auto view = e->createView();
    auto& entities = utils::EntityManager::get();
    auto eye = entities.create();
    auto camera = e->createCamera(eye);
    camera->setProjection(Camera::Projection::ORTHO,-1,1,-1,1,0.1,10);
    camera->lookAt({0,0,3},{0,0,0},{0,1,0});
    view->setCamera(camera);
    view->setViewport({0,0,128,128});
    view->setScene(scene);
    view->setPostProcessingEnabled(false);

    struct Vertex { float x,y,z,u,v; };
    std::vector<Vertex> vertices;
    std::vector<uint16_t> indices;
    for(int i=0; i<=64; ++i) {
        float u = i/64.f, a = (u-0.5f)*6.2831853f;
        for(float v : {0.f,1.f})
            vertices.push_back({0.75f*sinf(a),1.75f*(v-0.5f),0.75f*cosf(a),u,v});
        if (i < 64) for(int j : {0,2,1,1,2,3}) indices.push_back(2*i+j);
    }
    auto vb = VertexBuffer::Builder().vertexCount(vertices.size()).bufferCount(1)
        .attribute(VertexAttribute::POSITION,0,VertexBuffer::AttributeType::FLOAT3,0,sizeof(Vertex))
        .attribute(VertexAttribute::UV0,0,VertexBuffer::AttributeType::FLOAT2,offsetof(Vertex,u),sizeof(Vertex)).build(*e);
    vb->setBufferAt(*e,0,{vertices.data(),vertices.size()*sizeof(Vertex)});
    auto ib = IndexBuffer::Builder().indexCount(indices.size()).bufferType(IndexBuffer::IndexType::USHORT).build(*e);
    ib->setBuffer(*e,{indices.data(),indices.size()*sizeof(uint16_t)});

    std::ifstream input("label.filamat",std::ios::binary);
    std::vector<char> data(std::istreambuf_iterator<char>(input),{});
    assert(!data.empty());
    auto mat = Material::Builder().package(data.data(),data.size()).build(*e);
    auto instance = mat->createInstance();
    auto ink = Texture::Builder().width(16).height(16).levels(1).format(Texture::InternalFormat::RGBA8).build(*e);
    instance->setParameter("ink",ink,TextureSampler{});
    auto cylinder = entities.create();
    RenderableManager::Builder(1).boundingBox({{0,0,0},{0.75f,0.875f,0.75f}})
        .geometry(0,RenderableManager::PrimitiveType::TRIANGLES,vb,ib)
        .material(0,instance).build(*e,cylinder);
    scene->addEntity(cylinder);

    struct Pixel { uint8_t r,g,b,a; };
    Pixel texture[16][16], image[128][128]{};
    for (int pass=0; pass<2; ++pass) {
        Pixel label = pass ? Pixel{0,255,0,255} : Pixel{255,0,0,255};
        for (int y=0; y<16; ++y)
            for (int x=0; x<16; ++x)
                texture[y][x] = (x>=7 && x<9 && y>=5 && y<11) ? label : Pixel{0,0,255,255};
        ink->setImage(*e,0,{texture,sizeof(texture),Texture::Format::RGBA,Texture::Type::UBYTE});
        bool ready = r->beginFrame(sc);
        assert(ready);
        r->render(view);
        r->readPixels(0,0,128,128,{image,sizeof(image),Texture::Format::RGBA,Texture::Type::UBYTE});
        r->endFrame();
        e->flushAndWait();
        for (Pixel p : {image[64][64],image[64][30],image[4][4]}) printf("(%d,%d,%d) ",p.r,p.g,p.b);
        puts("");
        auto c = image[64][64], b = image[64][30], k = image[4][4];
        assert(c.r==label.r && c.g==label.g && c.b==0 && b.r==0 && b.g==0 && b.b==255 && k.r+k.g+k.b==0 && k.a==255);
    }
    e->destroy(view); e->destroy(scene); e->destroy(cylinder); e->destroy(eye);
    entities.destroy(cylinder); entities.destroy(eye);
    e->destroy(instance); e->destroy(mat); e->destroy(ink);
    e->destroy(vb); e->destroy(ib); e->destroy(r); e->destroy(sc);
    Engine::destroy(&e);
    puts("PASS Metal 128x128, two UV label textures, readPixels");
}
