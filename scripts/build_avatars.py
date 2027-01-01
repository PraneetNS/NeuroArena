"""Build the two original NeuroArena outfits from the pinned CC0 MakeHuman base.

Usage: python scripts/build_avatars.py SOURCE_DIRECTORY OUTPUT_DIRECTORY
Requires NumPy, SciPy and Pillow. Source paths are listed in LICENSES.md.
The exported GLBs can subsequently be compressed with glTF Transform and Basis Universal.
"""
import io
import json
import math
import re
import struct
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
from scipy.spatial.transform import Rotation

SOURCE, OUTPUT = map(Path, sys.argv[1:3])
OUTPUT.mkdir(parents=True, exist_ok=True)
RIG = json.loads((SOURCE / "default.mhskel").read_text())
WEIGHTS = json.loads((SOURCE / "default_weights.mhw").read_text())["weights"]


def read_obj(path, visible_group=None):
    vertices, uv, faces = [], [], []
    group = ""
    for line in path.read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == "g":
            group = fields[1]
        elif fields[0] == "v":
            vertices.append(list(map(float, fields[1:4])))
        elif fields[0] == "vt":
            u, v = map(float, fields[1:3])
            uv.append((u, 1 - v))
        elif fields[0] == "f" and (visible_group is None or group == visible_group):
            polygon = [tuple(int(n) - 1 for n in corner.split("/")[:2]) for corner in fields[1:]]
            faces.extend((polygon[0], polygon[i], polygon[i + 1]) for i in range(1, len(polygon) - 1))
    return np.array(vertices), np.array(uv), np.array(faces)


BASE, UV, FACES = read_obj(SOURCE / "base.obj", "body")


def fitted_asset(directory, body):
    """Pose the MakeClothes proxy on this character using its weighted anchors and fit offsets."""
    folder = SOURCE / directory
    vertices, uv, faces = read_obj(folder / (directory + ".obj"))
    mapping = (folder / (directory + ".mhclo")).read_text().splitlines()
    first = next(i for i, row in enumerate(mapping) if row.split()[:1] == ["verts"]) + 1
    anchors, weights, offsets = [], [], []
    scales = np.ones(3)
    for line in mapping[:first]:
        row = line.split()
        if row and row[0] in {"x_scale", "y_scale", "z_scale"}:
            axis = "xyz".index(row[0][0])
            scales[axis] = abs(body[int(row[1]), axis] - body[int(row[2]), axis]) / float(row[3])
    for line in mapping[first:]:
        row = line.split("#", 1)[0].split()
        if not row or row[0] in {"material", "vertexboneweights_file"}:
            continue
        if not row[0].isdigit():
            break
        if len(row) == 1:
            anchors.append([int(row[0])] * 3)
            weights.append([1, 0, 0])
            offsets.append([0, 0, 0])
        else:
            anchors.append([int(value) for value in row[:3]])
            weights.append([float(value) for value in row[3:6]])
            offsets.append([float(value) for value in row[6:9]])
        if len(anchors) == len(vertices):
            break
    if len(anchors) != len(vertices):
        raise ValueError(f"{directory} mapping has {len(anchors)} rows for {len(vertices)} vertices")
    vertices = np.sum(body[np.asarray(anchors)] * np.asarray(weights)[:, :, None], axis=1) + np.asarray(offsets) * scales
    pairs, indices = np.unique(faces.reshape(-1, 2), return_inverse=True, axis=0)
    return vertices[pairs[:, 0]], uv[pairs[:, 1]], indices.reshape(-1, 3)


class Glb:
    def __init__(self):
        self.data = bytearray()
        self.doc = {
            "asset": {"version": "2.0", "generator": "NeuroArena avatar workshop"},
            "buffers": [], "bufferViews": [], "accessors": [], "nodes": [], "meshes": [],
            "materials": [], "images": [], "textures": [], "animations": [],
        }

    def add(self, key, value):
        self.doc[key].append(value)
        return len(self.doc[key]) - 1

    def view(self, data, target=None):
        self.data.extend(bytes((-len(self.data)) % 4))
        view = {"buffer": 0, "byteOffset": len(self.data), "byteLength": len(data)}
        if target:
            view["target"] = target
        self.data.extend(data)
        return self.add("bufferViews", view)

    def array(self, value, kind, dtype="f4", target=None, bounds=False):
        array = np.asarray(value, dtype="<" + dtype)
        item = {
            "bufferView": self.view(array.tobytes(), target), "type": kind,
            "count": len(array), "componentType": {"f4": 5126, "u2": 5123, "u4": 5125}[dtype],
        }
        if bounds:
            array = array.reshape(len(array), -1)
            item.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        return self.add("accessors", item)

    def texture(self, image, name):
        buffer = io.BytesIO()
        image.save(buffer, format="PNG", optimize=True)
        return self.add("textures", {"source": self.add("images", {
            "bufferView": self.view(buffer.getvalue()), "mimeType": "image/png", "name": name,
        }), "name": name})

    def write(self, path):
        self.doc["buffers"] = [{"byteLength": len(self.data)}]
        document = json.dumps(self.doc, separators=(",", ":")).encode()
        document += b" " * (-len(document) % 4)
        self.data.extend(bytes((-len(self.data)) % 4))
        header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(document) + len(self.data), len(document), b"JSON")
        path.write_bytes(header + document + struct.pack("<I4s", len(self.data), b"BIN\0") + self.data)


def image8(data):
    return Image.fromarray(np.rint(np.clip(data, 0, 255)).astype("u1"))


def normal_map(height, relief):
    dy, dx = np.gradient(height)
    normal = np.stack((-dx * relief, dy * relief, np.ones_like(dx)), axis=2)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    return image8((normal * 0.5 + 0.5) * 255)


def roughness_map(rough, size):
    packed = np.zeros((*rough.shape, 3), dtype="u1")
    packed[:, :, 0] = 255
    packed[:, :, 1] = np.rint(np.clip(rough, 0, 1) * 255)
    return Image.fromarray(packed).resize((size, size), Image.Resampling.LANCZOS)


def textured_material(glb, name, albedo, normal, roughness, strength):
    return glb.add("materials", {
        "name": name,
        "normalTexture": {"index": glb.texture(normal, name + " normal"), "scale": strength},
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": glb.texture(albedo, name + " albedo")},
            "metallicFactor": 0, "roughnessFactor": 1,
            "metallicRoughnessTexture": {"index": glb.texture(roughness, name + " roughness metalness")},
        },
    })


def skin_material(glb, female):
    name = "young_asian_female" if female else "young_african_male"
    filename = "young_lightskinned_female_diffuse3.png" if female else "young_darkskinned_male_diffuse.png"
    source = Image.open(SOURCE / name / filename).convert("RGB")
    albedo = source.resize((2048, 2048), Image.Resampling.LANCZOS)
    luma = np.asarray(source.convert("L").resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.float32) / 255
    grain = luma - gaussian_filter(luma, 1.35)
    pores = np.clip(grain, -0.055, 0.055)
    roughness = np.clip(0.56 + (0.54 - gaussian_filter(luma, 5)) * 0.16 - pores * 0.32, .47, .69)
    return textured_material(glb, "Skin", albedo, normal_map(pores, 2.4), roughness_map(roughness, 512), .59)


def garment_positions(vertices, mask, size):
    """Rasterize the jacket in its actual UV islands so seams follow the cut."""
    positions = np.zeros((size, size, 3), dtype=np.float32)
    filled = np.zeros((size, size), dtype=bool)
    for triangle in FACES[mask]:
        uv = UV[triangle[:, 1]] * (size - 1)
        xmin, ymin = np.maximum(0, np.floor(uv.min(axis=0))).astype(int)
        xmax, ymax = np.minimum(size - 1, np.ceil(uv.max(axis=0))).astype(int)
        a, b = uv[1:] - uv[0]
        det = a[0] * b[1] - b[0] * a[1]
        if abs(det) < 1e-5:
            continue
        yy, xx = np.ogrid[ymin:ymax + 1, xmin:xmax + 1]
        px, py = xx - uv[0, 0], yy - uv[0, 1]
        w1 = (px * b[1] - py * b[0]) / det
        w2 = (a[0] * py - a[1] * px) / det
        w0 = 1 - w1 - w2
        covered = (w0 >= -.03) & (w1 >= -.03) & (w2 >= -.03)
        world = vertices[triangle[:, 0]]
        region = np.s_[ymin:ymax + 1, xmin:xmax + 1]
        positions[region][covered] = (w0[..., None] * world[0] + w1[..., None] * world[1] + w2[..., None] * world[2])[covered]
        filled[region] |= covered
    near = distance_transform_edt(~filled, return_distances=False, return_indices=True)
    return positions[near[0], near[1]]


def fabric_material(glb, female, vertices, mask, waist, collar):
    size = 2048
    x, y, z = garment_positions(vertices, mask, size).transpose(2, 0, 1)
    tex_y, tex_x = (np.arange(size, dtype=np.float32) / size)[:, None], (np.arange(size, dtype=np.float32) / size)[None, :]
    front = (z > .032) & (y > waist - .125) & (y < collar - .016)
    warp = np.sin(tex_x * math.tau * 378 + np.sin(tex_y * math.tau * 224) * .58)
    weft = np.sin(tex_y * math.tau * 394 + np.sin(tex_x * math.tau * 181) * .52)
    weave = (warp * weft * .54 + weft * .24 + warp * .14).astype(np.float32)
    wrinkle = np.sin(y * 126 + x * 28 + np.sin(x * 170) * .43) * np.exp(-((y - waist - .01) / .16) ** 2)
    zip_tape = np.exp(-(x / .012) ** 4) * front
    zip_teeth = (np.sin(y * 1760) > 0) * np.exp(-(x / .0036) ** 4) * front
    seam_distance = np.abs(x) - (.105 + (y - waist) * .096)
    piping = np.exp(-(seam_distance / .0039) ** 2) * front
    stitch = (np.sin(y * 880) > .18) * np.exp(-((seam_distance - .0041) / .0013) ** 2) * front
    pocket = np.exp(-((x + .087) / .049) ** 6 - ((y - (waist + .235) + x * .35) / .028) ** 6) * front
    pocket_zip = np.exp(-((x + .087) / .044) ** 8 - ((y - (waist + .244) + x * .35) / .003) ** 2) * front
    belt = np.exp(-((y - waist + .103) / .024) ** 6) * (np.abs(x) < .208)
    collar_binding = np.exp(-((y - collar + .011) / .019) ** 6) * (np.abs(x) < .115)
    reinforced = np.exp(-((y - .57) / .125) ** 6) * (z > .027)
    shell = np.asarray([64, 88, 81] if female else [53, 69, 83], dtype=np.float32)
    tone = weave * 3.4 + wrinkle * 6.1 - zip_tape * 24 - belt * 21 - pocket * 11 - reinforced * 8 - collar_binding * 17
    coloration = shell + tone[..., None] + piping[..., None] * [11, 19, 19]
    coloration += stitch[..., None] * [29, 34, 31] + zip_teeth[..., None] * [36, 39, 40]
    coloration += pocket_zip[..., None] * [20, 28, 29]
    height = weave * .13 + wrinkle * .12 + zip_tape * .13 + zip_teeth * .63 + piping * .38 + stitch * .12 + pocket * .29 + pocket_zip * .23
    rough = .83 + weave * .035 - zip_teeth * .35 - pocket_zip * .25 - reinforced * .08
    return textured_material(glb, "Main", image8(coloration), normal_map(height, 1.55), roughness_map(rough, 512), .82)


def material(glb, name, color, roughness=0.55, metal=0, **kwargs):
    return glb.add("materials", {
        "name": name, "pbrMetallicRoughness": {"baseColorFactor": [*color, 1], "metallicFactor": metal,
                                               "roughnessFactor": roughness}, **kwargs,
    })


def unit(vector):
    return vector / max(1e-9, np.linalg.norm(vector))


def align(left, right):
    left, right = unit(left), unit(right)
    cross = np.cross(left, right)
    return Rotation.from_rotvec(unit(cross) * math.atan2(np.linalg.norm(cross), np.dot(left, right)))


def compile_character(female):
    name = "Mira" if female else "Aren"
    glb = Glb()
    body = BASE.copy()
    target = "asian-female-young.target" if female else "african-male-young.target"
    for line in (SOURCE / target).read_text().splitlines():
        row = line.split()
        if len(row) == 4 and row[0].isdigit():
            body[int(row[0])] += np.array(row[1:], float)
    floor = body[FACES[:, :, 0].ravel(), 1].min()
    body[:, 1] -= floor
    body *= (1.73 if female else 1.85) / body[FACES[:, :, 0].ravel(), 1].max()

    def joint(name, end="head"):
        return body[RIG["joints"][RIG["bones"][name][end]]].mean(axis=0)

    bone_names, bone_parents, points, translate_names = [], [], [], {}

    def bone(name, point, parent=None, source=None):
        index = len(bone_names)
        bone_names.append(name)
        bone_parents.append(parent)
        points.append(np.asarray(point))
        if source:
            translate_names[source] = index
        return index

    hips = bone("Hips", joint("spine05"), source="root")
    spine = bone("Spine", joint("spine03"), hips, "spine03")
    torso = bone("Torso", joint("spine01"), spine, "spine01")
    neck = bone("Neck", joint("neck01"), torso, "neck01")
    head = bone("Head", joint("head"), neck, "head")
    arms, legs = {}, {}
    for side in ["L", "R"]:
        upper = bone("UpperArm." + side, joint("upperarm01." + side), torso, "upperarm01." + side)
        lower = bone("LowerArm." + side, joint("lowerarm01." + side), upper, "lowerarm01." + side)
        hand = bone("Fist." + side, joint("wrist." + side), lower, "wrist." + side)
        thigh = bone("UpperLeg." + side, joint("upperleg01." + side), hips, "upperleg01." + side)
        shin = bone("LowerLeg." + side, joint("lowerleg01." + side), thigh, "lowerleg01." + side)
        foot = bone("Foot." + side, joint("foot." + side), shin, "foot." + side)
        arms[side] = (upper, lower, hand)
        legs[side] = (thigh, shin, foot)
    hair_name = "ponytail01" if female else "short03"
    hair_vertices, hair_uv, hair_faces = fitted_asset(hair_name, body)
    crown = np.array(points[head])
    pony_base = crown + np.array([0, .025, -.078])
    if female:
        back = hair_vertices[(hair_vertices[:, 2] < crown[2] - .074) & (hair_vertices[:, 1] < crown[1] + .085)]
        if len(back):
            pony_base = back[back[:, 1] >= np.quantile(back[:, 1], .82)].mean(axis=0)
    pony = [bone("HairBase", pony_base, head)]
    pony.append(bone("HairMid", points[pony[-1]] + [0, -0.075, -0.028], pony[-1]))
    pony.append(bone("HairTip", points[pony[-1]] + [0, -0.08, 0.0], pony[-1]))
    points = np.array(points)
    bones = [glb.add("nodes", {"name": k, "translation": (points[i] if p is None else points[i] - points[p]).tolist()})
             for i, (k, p) in enumerate(zip(bone_names, bone_parents))]
    for i, parent in enumerate(bone_parents):
        if parent is not None:
            glb.doc["nodes"][bones[parent]].setdefault("children", []).append(bones[i])

    def map_weight(key):
        if key in translate_names:
            return translate_names[key]
        if key.startswith("spine"):
            return spine if key in {"spine02", "spine04"} else hips
        suffix = key[-1]
        for starts, slot, family in (
            (("clavicle", "shoulder", "breast"), -1, arms),
            (("upperarm",), 0, arms), (("lowerarm",), 1, arms), (("finger", "metacarpal"), 2, arms),
            (("upperleg",), 0, legs), (("lowerleg",), 1, legs), (("toe",), 2, legs),
        ):
            if suffix in family and key.startswith(starts):
                return torso if slot < 0 else family[suffix][slot]
        if key.startswith("pelvis"):
            return hips
        if key.startswith("neck"):
            return neck
        return head

    dense_weights = np.zeros((len(body), len(bones)))
    for key, items in WEIGHTS.items():
        indices, weights = np.asarray(items).T
        dense_weights[indices.astype(int), map_weight(key)] += weights
    weight_joints = np.argsort(-dense_weights, axis=1)[:, :4]
    weight_vals = np.take_along_axis(dense_weights, weight_joints, axis=1)
    weight_vals[weight_vals.sum(axis=1) == 0, 0] = 1
    weight_vals /= weight_vals.sum(axis=1, keepdims=True)

    skin = skin_material(glb, female)
    dark = material(glb, "Reinforced polymer", (0.034, 0.046, 0.047), 0.65, 0.12)
    steel = material(glb, "Brushed hardware", (0.16, 0.22, 0.28), 0.31, 0.72)
    accent = material(glb, "NeuralAccents", (0.033, 0.58, 0.69), 0.32, 0.38, emissiveFactor=[0.08, 0.77, 0.89])
    def image_material(name, path, color, roughness, size=None, **settings):
        image = Image.open(SOURCE / path)
        image = image.convert("RGBA" if settings.get("alphaMode") else "RGB")
        if size:
            image = image.resize((size, size), Image.Resampling.LANCZOS)
        index = material(glb, name, color, roughness, **settings)
        label = name + (" alpha" if settings.get("alphaMode") else " albedo")
        glb.doc["materials"][index]["pbrMetallicRoughness"]["baseColorTexture"] = {"index": glb.texture(image, label)}
        return index

    eye_mat = image_material("Eyes", "materials/brownlight_eye.png", (.78, .74, .69), .23, 512)
    brow_mat = image_material("Eyebrows", "eyebrow001/eyebrow001.png", (.48, .37, .30), .74,
                              alphaMode="MASK", alphaCutoff=.34, doubleSided=True)
    hair = image_material("HairCards", f"{hair_name}/{hair_name}_diffuse.png", (.54, .47, .43), .46,
                          1024, alphaMode="MASK", alphaCutoff=.38, doubleSided=True)
    shoes = image_material("Field boots", "shoes02/shoes02_diffuse.png", (.52, .54, .54), .73)
    primitives = []
    attachments = defaultdict(list)

    def primitive(vertices, faces, normals, uv, mat, joints, weights, colors=None, morphs=None):
        attributes = {
            "POSITION": glb.array(vertices, "VEC3", target=34962, bounds=True),
            "NORMAL": glb.array(normals, "VEC3", target=34962),
            "TEXCOORD_0": glb.array(uv, "VEC2", target=34962),
            "JOINTS_0": glb.array(joints, "VEC4", "u2", 34962),
            "WEIGHTS_0": glb.array(weights, "VEC4", target=34962),
        }
        if colors is not None:
            attributes["COLOR_0"] = glb.array(colors, "VEC3", target=34962)
        entry = {"attributes": attributes, "indices": glb.array(np.asarray(faces).ravel(), "SCALAR", "u2", 34963), "material": mat}
        if morphs:
            entry["targets"] = [{"POSITION": glb.array(morph, "VEC3", target=34962, bounds=True)} for morph in morphs]
        primitives.append(entry)

    def smooth_normals(vertices, triangles):
        trip = vertices[triangles]
        normal = np.cross(trip[:, 1] - trip[:, 0], trip[:, 2] - trip[:, 0])
        out = np.zeros_like(vertices)
        for column in range(3):
            np.add.at(out, triangles[:, column], normal)
        return out / np.maximum(1e-9, np.linalg.norm(out, axis=1, keepdims=True))

    body_tri = FACES[:, :, 0]
    normal = smooth_normals(body, body_tri)
    eye_center = joint("eye.L")
    collar = points[neck, 1] + 0.004
    front = body[:, 2] > points[head, 2] + 0.079
    blink = np.zeros_like(body)
    smile = np.zeros_like(body)
    for sign in [-1, 1]:
        rel = body - eye_center * [sign, 1, 1]
        lid = np.exp(-(rel[:, 0] / 0.021) ** 4 - (rel[:, 1] / 0.021) ** 4) * (rel[:, 2] > 0.003)
        blink[:, 1] -= rel[:, 1] * lid * 0.95
    smile[:, 1] = np.exp(-((np.abs(body[:, 0]) - 0.028) / 0.019) ** 2
                        - ((body[:, 1] - eye_center[1] + 0.058) / 0.018) ** 2) * front * .007
    center = body[body_tri].mean(axis=1)
    face_skin = center[:, 1] > collar
    face_gear = np.abs(center[:, 0]) > np.abs(points[arms["L"][2], 0]) - 0.020
    boot_delete = np.zeros(len(body), dtype=bool)
    boot_range = (SOURCE / "shoes02/shoes02.mhclo").read_text().split("delete_verts", 1)[1]
    for first, last in re.findall(r"(\d+)(?:\s*-\s*(\d+))?", boot_range):
        boot_delete[int(first):int(last or first)+1] = True
    covered_by_boot = boot_delete[body_tri].all(axis=1)
    # Expand the jacket slightly over the shoulders and chest. The original mesh is fully clothed below the collar.
    waist = points[spine, 1]
    jacket = np.clip((body[:, 1] - waist + .11) / .12, 0, 1) * np.clip((collar - body[:, 1]) / .07, 0, 1)
    dressed = body + normal * (.004 + jacket[:, None] * .012) * (body[:, 1, None] < collar)
    x, y, z = body.T
    chest_front = np.clip((z - .045) / .06, 0, 1) * np.clip((.20 - np.abs(x)) / .065, 0, 1)
    chest_front *= np.clip((y - waist + .04) / .13, 0, 1) * np.clip((collar - y) / .12, 0, 1)
    plate_depth = (.163 if female else .159) - .045 * (x / .15) ** 2
    dressed[:, 2] += (plate_depth - dressed[:, 2]) * chest_front
    hips_front = np.clip((.16 - np.abs(x)) / .10, 0, 1) * np.exp(-((y - points[hips, 1] + .045) / .094) ** 4)
    dressed[:, 2] += (.096 - dressed[:, 2]) * hips_front * np.clip((z - .025) / .06, 0, 1)
    trouser_volume = .012 * np.exp(-((y - .52) / .31) ** 4)
    dressed += trouser_volume[:, None] * normal * (y[:, None] < waist - .2)
    neckline = np.intersect1d(body_tri[face_skin], body_tri[~face_skin])
    dressed[neckline, 1] = collar
    normal = smooth_normals(dressed, body_tri)
    shell = ~face_skin & ~face_gear & ~covered_by_boot
    fabric = fabric_material(glb, female, dressed, shell, waist, collar)
    for mask, mat in ((face_skin, skin), (shell, fabric), (~face_skin & face_gear, dark)):
        pairs, indices = np.unique(FACES[mask].reshape(-1, 2), return_inverse=True, axis=0)
        verts, uv_ids = pairs.T
        morph = [blink[verts], smile[verts]] if mat == skin else None
        primitive(dressed[verts], indices, normal[verts], UV[uv_ids], mat, weight_joints[verts], weight_vals[verts],
                  morphs=morph)

    def attachment(vertices, faces, uv, mat, joint_index):
        vertices, faces = np.asarray(vertices), np.asarray(faces)
        slots = np.zeros((len(vertices), 4), int)
        slots[:, 0] = joint_index
        weights = np.zeros_like(slots, dtype=float)
        weights[:, 0] = 1
        attachments[mat].append((vertices, faces, smooth_normals(vertices, faces), uv, slots, weights))

    def orb(origin, dimensions, mat, joint_index, rings=12, sections=28):
        vertices, uv, faces = [], [], []
        for row in range(rings + 1):
            theta = math.pi * row / rings
            for col in range(sections + 1):
                turn = math.tau * col / sections
                axis = np.array([math.sin(theta) * math.cos(turn), math.cos(theta), -math.sin(theta) * math.sin(turn)])
                vertices.append(np.array(origin) + axis * np.array(dimensions))
                uv.append([col / sections, row / rings])
        for row in range(rings):
            for col in range(sections):
                a = row * (sections + 1) + col
                b = a + sections + 1
                faces += [(a, b, a + 1), (a + 1, b, b + 1)]
        attachment(vertices, faces, uv, mat, joint_index)

    def panel(origin, width, height, depth, mat, joint_index):
        outline = np.array([[-.8,-1], [.8,-1], [1,-.66], [1,.66], [.8,1], [-.8,1], [-1,.66], [-1,-.66]])
        outline *= [.5 * width, .5 * height]
        vertices = np.vstack([
            np.column_stack([outline, np.zeros(8)]),
            np.column_stack([outline * .87, np.full(8, depth)]),
        ]) + origin
        faces = [(8, j, j+1) for j in range(9, 15)]
        for j in range(8):
            k = (j+1) % 8
            faces += [(j, k, j+8), (k, k+8, j+8)]
        if depth < 0:
            faces = [(a, c, b) for a, b, c in faces]
        attachment(vertices, faces, np.zeros((16, 2)), mat, joint_index)

    for side in ["L", "R"]:
        upper, _, hand = arms[side]
        sign = 1 if side == "L" else -1
        orb(points[upper] + [sign * .010, .032, .01], (.075, .028, .069), dark, upper, rings=8, sections=16)
        orb(points[upper] + [sign * .059, .05, .02], (.019, .012, .042), accent, upper, rings=5, sections=10)
        orb(points[hand] + [0, .014, .012], (.043, .038, .023), steel, hand, rings=6, sections=16)
    comms = np.array([.094, points[torso, 1] + .066, .143])
    panel(comms, .076, .049, .022, dark, torso)
    panel(comms + [0,-.002,.022], .055, .027, .003, steel, torso)
    panel(comms + [0,.006,.025], .040, .004, .002, accent, torso)
    panel(np.array([0, waist - .103, .103]), .074, .035, .016, steel, hips)
    for side in [-1, 1]:
        thigh, shin, _ = legs["L" if side > 0 else "R"]
        pad = (points[thigh] + points[shin]) * .5 + [side * .042, -.03, .069]
        panel(pad, .091, .137, .023, dark, thigh)
        panel(pad + [0,.042,.021], .076, .025, .008, steel, thigh)
        panel(points[shin] + [0, -.004, .066], .085, .104, .027, dark, shin)
    pouch = points[torso] + [0, -.032, -.115]
    panel(pouch, .215, .247, -.019, dark, torso)
    panel(pouch + [0,-.015,-.021], .168, .161, -.014, steel, torso)

    for proxy, mat in [("low-poly", eye_mat), ("eyebrow001", brow_mat)]:
        fitted, uv, faces = fitted_asset(proxy, body)
        attachment(fitted, faces, uv, mat, head)

    boot_vertices, boot_uv, boot_faces = fitted_asset("shoes02", body)
    boot_vertices[:, 1] = np.maximum(-.004, boot_vertices[:, 1])
    boot_joints = np.zeros((len(boot_vertices), 4), dtype=int)
    boot_weights = np.zeros_like(boot_joints, dtype=float)
    for side, mask in [("L", boot_vertices[:, 0] >= 0), ("R", boot_vertices[:, 0] < 0)]:
        _, shin, foot = legs[side]
        boot_joints[mask, :2] = [foot, shin]
        cuff = np.clip((boot_vertices[mask, 1] - points[foot, 1] - .017) / .082, 0, 1)
        boot_weights[mask, 0] = 1 - cuff
        boot_weights[mask, 1] = cuff
    cuff_shade = 1 - np.clip((boot_vertices[:, 1] - .105) / .048, 0, 1) * .69
    primitive(boot_vertices, boot_faces, smooth_normals(boot_vertices, boot_faces),
              boot_uv, shoes, boot_joints, boot_weights, np.repeat(cuff_shade[:, None], 3, axis=1))

    if female:
        # Only the hanging rear section flexes. The fitted cap stays on the head.
        rear = np.clip((crown[2] - .06 - hair_vertices[:, 2]) / .045, 0, 1)
        fall = pony_base[1] - hair_vertices[:, 1]
        root = rear * np.clip(fall / .065, 0, 1)
        middle = np.clip((fall - .065) / .08, 0, 1)
        tip = np.clip((fall - .145) / .08, 0, 1)
        slots = np.tile([head, *pony], (len(hair_vertices), 1))
        weights = np.stack([1 - root, root * (1 - middle), root * (middle - tip), root * tip], axis=1)
        primitive(hair_vertices, hair_faces, smooth_normals(hair_vertices, hair_faces), hair_uv, hair, slots, weights)
    else:
        attachment(hair_vertices, hair_faces, hair_uv, hair, head)

    for mat, parts in attachments.items():
        vertices, faces, normals, uv, slots, weights = zip(*parts)
        starts = np.cumsum([0] + [len(part) for part in vertices[:-1]])
        primitive(np.concatenate(vertices), np.concatenate([part + start for part, start in zip(faces, starts)]),
                  np.concatenate(normals), np.concatenate(uv), mat, np.concatenate(slots), np.concatenate(weights))

    # Keep facial morph buffers local to the head. Every primitive of a glTF mesh must have the same targets.
    face_mesh = glb.add("meshes", {"name": name + " face", "primitives": [part for part in primitives if "targets" in part],
                                    "weights": [0, 0], "extras": {"targetNames": ["Blink", "FocusSmile"]}})
    body_mesh = glb.add("meshes", {"name": name, "primitives": [part for part in primitives if "targets" not in part]})
    inv_binds = np.tile(np.eye(4), (len(bones), 1, 1))
    inv_binds[:, :3, 3] = -points
    glb.doc["skins"] = [{"inverseBindMatrices": glb.array(inv_binds.transpose(0, 2, 1), "MAT4"), "joints": bones, "skeleton": hips}]
    model = glb.add("nodes", {"name": "AvatarBody", "mesh": body_mesh, "skin": 0})
    face = glb.add("nodes", {"name": "AvatarFace", "mesh": face_mesh, "skin": 0})
    glb.doc["scenes"] = [{"nodes": [hips, model, face], "extras": {"neuroArenaAvatar": True}}]
    glb.doc["scene"] = 0
    animate(glb, hips, torso, neck, arms, legs, points)
    glb.write(OUTPUT / (name.lower() + ".glb"))


def animate(glb, hips, torso, neck, arms, legs, points):
    for name, duration in [("Idle", 3.2), ("Walk", .94), ("Run", .65), ("Jump", .54),
                           ("Jump_Land", .31), ("Punch", .52), ("No", 1.15), ("Celebrate", 1.7)]:
        times = np.linspace(0, duration, 33)
        time = glb.array(times, "SCALAR", bounds=True)
        animation = {"name": name, "channels": [], "samplers": []}
        translations = []
        rotations = defaultdict(list)
        for index in range(len(times)):
            t = index / (len(times) - 1)
            moving = name in {"Walk", "Run"}
            cycle = math.tau * t
            power = 1 if name == "Run" else .56
            bob = (math.cos(cycle * 2) * .013 - .008) * power if moving else math.sin(cycle) * .006
            if name == "Jump_Land":
                bob = -.085 * math.sin(math.pi * t)
            translations.append(points[hips] + [0, bob, 0])
            rotations[torso].append(Rotation.from_euler("yx", [.045 * math.sin(cycle) if moving else .018 * math.sin(cycle),
                                     -.1 if name == "Run" else .025 * math.sin(cycle)]).as_quat())
            rotations[neck].append(Rotation.from_euler("y", math.sin(cycle) * (.18 if name == "No" else .038)).as_quat())
            for side in ["L", "R"]:
                s = 1 if side == "L" else -1
                phase = (t + (0 if s > 0 else .5)) % 1
                stride = (.43 if name == "Run" else .29)
                forwards = (1 - phase / .58 * 2) * stride if moving and phase <= .58 else -stride * math.cos(math.pi * (phase - .58) / .42) if moving else .02
                lift = math.sin(math.pi * (phase - .58) / .42) * (.17 if name == "Run" else .08) if moving and phase > .58 else 0
                thigh, shin, foot = legs[side]
                hip = points[thigh] + [0, bob, 0]
                goal = points[foot] + [-points[foot, 0] * .36, lift, forwards]
                if name == "Jump":
                    goal += [0, math.sin(math.pi * t) * .15, s * .14]
                thigh_dir, shin_dir = points[shin] - points[thigh], points[foot] - points[shin]
                a, b = np.linalg.norm(thigh_dir), np.linalg.norm(shin_dir)
                ray = unit(goal - hip)
                d = np.clip(np.linalg.norm(goal - hip), abs(a - b) + .0001, a + b - .001)
                knee_distance = (a*a - b*b + d*d) / (2*d)
                pole = unit(np.array([0, 0, 1]) - ray * ray[2])
                knee = hip + knee_distance * ray + pole * math.sqrt(max(0, a*a - knee_distance*knee_distance))
                thigh_q = align(thigh_dir, knee - hip)
                shin_q = align(shin_dir, hip + ray * d - knee)
                rotations[thigh].append(thigh_q.as_quat())
                rotations[shin].append((thigh_q.inv() * shin_q).as_quat())
                rotations[foot].append((shin_q.inv() * Rotation.from_euler("x", lift * 1.6)).as_quat())
                upper, lower, hand = arms[side]
                swing = math.cos(cycle) * s * .6 * power if moving else math.sin(cycle) * .025
                drop = -.45 * s
                elbow = -.16
                if name == "Punch" and s < 0:
                    swing -= math.sin(math.pi * t) * .92
                    elbow -= math.sin(math.pi * t) * .44
                if name == "Celebrate":
                    drop += s * math.sin(math.pi * t) * 1.7
                    elbow -= .5
                rotations[upper].append(Rotation.from_euler("xz", [swing, drop]).as_quat())
                rotations[lower].append(Rotation.from_euler("x", elbow).as_quat())
                rotations[hand].append(Rotation.from_euler("y", s * .065).as_quat())
        for node, path, values, kind in [(hips, "translation", translations, "VEC3")] + [
            (node, "rotation", value, "VEC4") for node, value in rotations.items()
        ]:
            if path == "rotation":
                for i in range(1, len(values)):
                    if np.dot(values[i-1], values[i]) < 0:
                        values[i] = -values[i]
            animation["channels"].append({"sampler": len(animation["samplers"]), "target": {"node": node, "path": path}})
            animation["samplers"].append({"input": time, "output": glb.array(values, kind), "interpolation": "LINEAR"})
        glb.doc["animations"].append(animation)


for is_female in [False, True]:
    compile_character(is_female)
