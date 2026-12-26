---
name: mogup-label
description: Write a believable, fictional back label for consumer packaging in Mogup. Use it to generate the ingredients, net quantity and information blocks of a label for a chosen country or for several markets.
---

# Back label for a mockup

Work out the product category, the country of sale, the likely units and the usual serving for this packaging. Keep the net quantity, product variant, name and details set by the author. The note field holds wishes about the text and the composition. Follow them within the limits of the layout. Where data is missing, invent consistent demo values.

## Markets

- United States (us). Use American English, Ingredients and, where needed, Contains. Choose the serving size with the total weight in mind. From the values per 100 g the editor calculates the per-serving figures for the Nutrition Facts block and repeats the quantity in ounces.
- Russia (ru). Write in Russian. For food give the ingredients in descending order of weight, the significant allergens and a short phrase about storage or shelf life. The editor prints the nutrition values per 100 g or 100 ml and the large quantity in metric units.
- Mixed (mixed). Russian and English, unless the author names another pair. Put two short versions into parallel paragraphs. The ingredients, units and quantity must match. The shared table and the net quantity are printed once.
- Another country (intl). Take country, the local language and the accepted units into account. For food, write a short localized nutrition line directly in the text. Do not add the American table automatically.

## Layout

Put the name on the first line. Leave two or three short paragraphs separated by an empty line. In a narrow area shorten the text. Do not fill space with slogans. For cosmetics, household products and technical containers use directions, materials, volume or density as appropriate. Leave out nutrition values for non-food products.

Do not draw a barcode with text. The editor places it at the bottom right with margins, and the net quantity in large type opposite. Swap the sides on request. Use a backing panel only when contrast is too low. Do not add marks, certificates, real addresses, registration numbers or statements of conformity. This is a graphic mockup with fictional data.

## Reply for the editor

Return one JSON object without Markdown. The text must not contain technical keys, layout instructions, or a repeat of the net quantity or the barcode.

- text: up to 320 characters, up to 420 for the mixed version.
- amount: a number and the unit g, kg, ml or l.
- facts: for food, an array of five numbers. In this order: kcal, then fat, carbohydrates and protein in grams per 100 g or 100 ml, then the serving size in grams or milliliters. For other products return null.
- side: right or left, the side of the barcode.

Check the quantity, the plausibility of the energy value, and that the language matches the country and the author's wishes.
